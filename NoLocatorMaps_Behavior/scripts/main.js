import {world,system,BlockTypes,BlockVolume,EquipmentSlot} from '@minecraft/server';

// Bedrock uses the same item ids for ordinary and locator maps, and scripts
// cannot tell them apart, so every map is removed.
const MAPS=new Set(['minecraft:empty_map','minecraft:filled_map']);
const DIMENSIONS=['overworld','nether','the_end'];
const CHUNK_RADIUS=3;      // chunks around each player searched for storage/frames
const SWEEP_PAUSE=100;     // ticks between finished block sweeps

const FRAMES=['minecraft:frame','minecraft:glow_frame'];
const COLORS=['white','orange','magenta','light_blue','yellow','lime','pink','gray',
 'light_gray','cyan','purple','blue','brown','green','red','black','undyed'];
const COPPER=['','exposed_','weathered_','oxidized_'];
const WOODS=['oak','spruce','birch','jungle','acacia','dark_oak','mangrove','cherry',
 'pale_oak','poplar','bamboo','crimson','warped'];
const STORAGE=['chest','trapped_chest','barrel','hopper','dispenser','dropper','crafter',
 ...COLORS.map(c=>`${c}_shulker_box`),
 ...WOODS.map(w=>`${w}_shelf`),
 ...COPPER.flatMap(c=>[`${c}copper_chest`,`waxed_${c}copper_chest`])
].map(id=>`minecraft:${id}`);

const isMap=stack=>!!stack&&MAPS.has(stack.typeId);
// Entities and chunks can unload between lookup and use; skip those.
const attempt=(fn,fallback)=>{try{return fn();}catch{return fallback;}};

/** Deletes maps in a container, including those inside bundles and shulker boxes. */
function purgeContainer(container){
 if(!container)return false;
 let changed=false;
 for(let slot=0;slot<container.size;slot++){
  attempt(()=>{
   const stack=container.getItem(slot);
   if(!stack)return;
   if(isMap(stack)){container.setItem(slot,undefined);changed=true;return;}
   if(purgeContainer(stack.getComponent('minecraft:inventory')?.container)){
    container.setItem(slot,stack);changed=true;
   }
  });
 }
 return changed;
}

function purgePlayer(player){
 attempt(()=>purgeContainer(player.getComponent('minecraft:inventory')?.container));
 attempt(()=>{
  const equipment=player.getComponent('minecraft:equippable');
  if(isMap(equipment?.getEquipment(EquipmentSlot.Offhand)))equipment.setEquipment(EquipmentSlot.Offhand,undefined);
 });
 attempt(()=>{
  const cursor=player.getComponent('minecraft:cursor_inventory');
  if(isMap(cursor?.item))cursor.clear();
 });
}

function purgeEntity(entity){
 attempt(()=>{
  if(!entity.isValid||entity.typeId==='minecraft:player')return;
  if(entity.typeId==='minecraft:item'){
   if(isMap(entity.getComponent('minecraft:item')?.itemStack))entity.remove();
  }else purgeContainer(entity.getComponent('minecraft:inventory')?.container);
 });
}

function purgeBlock(block){
 if(!block)return;
 if(!FRAMES.includes(block.typeId)){
  purgeContainer(block.getComponent('minecraft:inventory')?.container);
  return;
 }
 if(!block.permutation.getState('item_frame_map_bit'))return;
 // Replacing the frame drops its stored item without spawning it.
 const empty=block.permutation.withState('item_frame_map_bit',false);
 block.setType('minecraft:air');
 block.setPermutation(empty);
}

// ---- Instant reactions -------------------------------------------------
world.afterEvents.playerInventoryItemChange.subscribe(({player,itemStack})=>{
 if(isMap(itemStack))purgePlayer(player);
});
world.afterEvents.playerSpawn.subscribe(({player})=>purgePlayer(player));
world.afterEvents.entitySpawn.subscribe(({entity})=>purgeEntity(entity));
world.afterEvents.entityLoad.subscribe(({entity})=>purgeEntity(entity));
world.beforeEvents.entityItemPickup.subscribe(ev=>{
 if(isMap(attempt(()=>ev.item.getComponent('minecraft:item')?.itemStack)))ev.cancel=true;
});
world.beforeEvents.itemUse.subscribe(ev=>{
 if(!isMap(ev.itemStack))return;
 ev.cancel=true;
 const player=ev.source;
 system.run(()=>purgePlayer(player));
});
world.beforeEvents.playerInteractWithBlock.subscribe(ev=>{
 const {player,block}=ev;
 if(isMap(ev.itemStack))ev.cancel=true;
 // Storage is emptied of maps as it opens, before the sweep reaches it.
 system.run(()=>{purgePlayer(player);attempt(()=>purgeBlock(block));});
});

// ---- Safety nets -------------------------------------------------------
system.runInterval(()=>{for(const player of world.getAllPlayers())purgePlayer(player);},4);
system.runInterval(()=>{
 for(const id of DIMENSIONS)
  for(const entity of attempt(()=>world.getDimension(id).getEntities(),[]))purgeEntity(entity);
},40);

/** Walks loaded chunks around players a section at a time so it never stalls a tick. */
function* sweepBlocks(){
 const includeTypes=[...STORAGE,...FRAMES].filter(id=>BlockTypes.get(id));
 const seen=new Set();
 for(const player of world.getAllPlayers()){
  const spot=attempt(()=>({dim:player.dimension,at:player.location}));
  if(!spot)continue;
  const {dim,at}=spot,{min,max}=dim.heightRange;
  const px=Math.floor(at.x/16),pz=Math.floor(at.z/16);
  for(let cx=px-CHUNK_RADIUS;cx<=px+CHUNK_RADIUS;cx++)for(let cz=pz-CHUNK_RADIUS;cz<=pz+CHUNK_RADIUS;cz++){
   const key=`${dim.id}:${cx}:${cz}`;
   if(seen.has(key))continue;
   seen.add(key);
   for(let y=min;y<max;y+=16){
    attempt(()=>{
     const volume=new BlockVolume({x:cx*16,y,z:cz*16},{x:cx*16+15,y:Math.min(y+15,max-1),z:cz*16+15});
     for(const pos of dim.getBlocks(volume,{includeTypes},true).getBlockLocationIterator())
      attempt(()=>purgeBlock(dim.getBlock(pos)));
    });
    yield;
   }
  }
 }
}
function* sweepForever(){
 try{yield* sweepBlocks();}
 catch(e){console.warn(`[No Locator Maps] sweep failed: ${e}`);}
 finally{system.runTimeout(startSweep,SWEEP_PAUSE);}
}
function startSweep(){system.runJob(sweepForever());}
world.afterEvents.worldLoad.subscribe(startSweep);
