import {world,system,EquipmentSlot} from '@minecraft/server';
import './button_room.js';

// Bedrock uses the same item ids for ordinary and locator maps, and scripts
// cannot tell them apart, so both are removed.
const MAPS=new Set(['minecraft:empty_map','minecraft:filled_map']);
const DIMENSIONS=['overworld','nether','the_end'];

const isMap=stack=>!!stack&&MAPS.has(stack.typeId);
// Players and items can disappear between lookup and use; skip those.
const attempt=(fn,fallback)=>{try{return fn();}catch{return fallback;}};

/** Crafted maps land on the cursor or in the inventory. */
function purgePlayer(player){
 attempt(()=>{
  const cursor=player.getComponent('minecraft:cursor_inventory');
  if(isMap(cursor?.item))cursor.clear();
 });
 attempt(()=>{
  const container=player.getComponent('minecraft:inventory')?.container;
  if(!container)return;
  for(let slot=0;slot<container.size;slot++)
   if(isMap(container.getItem(slot)))container.setItem(slot,undefined);
 });
 attempt(()=>{
  const equipment=player.getComponent('minecraft:equippable');
  if(isMap(equipment?.getEquipment(EquipmentSlot.Offhand)))equipment.setEquipment(EquipmentSlot.Offhand,undefined);
 });
}

function purgeDrop(entity){
 attempt(()=>{
  if(entity.isValid&&entity.typeId==='minecraft:item'
   &&isMap(entity.getComponent('minecraft:item')?.itemStack))entity.remove();
 });
}

world.afterEvents.playerInventoryItemChange.subscribe(({player,itemStack})=>{
 if(isMap(itemStack))purgePlayer(player);
});
world.afterEvents.entitySpawn.subscribe(({entity})=>purgeDrop(entity));
world.afterEvents.entityLoad.subscribe(({entity})=>purgeDrop(entity));

// The cursor has no change event, so players are checked every tick.
system.runInterval(()=>{for(const player of world.getAllPlayers())purgePlayer(player);},1);
// Catches maps already on the floor when the pack is first added.
system.runInterval(()=>{
 for(const id of DIMENSIONS)
  for(const entity of attempt(()=>world.getDimension(id).getEntities({type:'minecraft:item'}),[]))purgeDrop(entity);
},10);
