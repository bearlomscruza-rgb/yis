import {world,system} from '@minecraft/server';

// The button room, a 5x5x5 room at a fixed underground spot in the Overworld.
// Built once per world, the first time a player gets close enough for the area to be loaded.
const ORIGIN={x:-4500,y:-10,z:1500};   // lowest corner: fills X -4500..-4496, Y -10..-6, Z 1500..1504
const SIZE=5;
const STRUCTURE='locatormapdeleter:button_room';
const PLACED='locatormapdeleter:button_room_placed';
let retryTick=0;

function loaded(dim){
 for(const dx of [0,SIZE-1])for(const dz of [0,SIZE-1]){
  try{if(!dim.getBlock({x:ORIGIN.x+dx,y:ORIGIN.y,z:ORIGIN.z+dz}))return false;}catch{return false;}
 }
 return true;
}
const timer=system.runInterval(()=>{
 if(system.currentTick<retryTick)return;
 try{
  if(world.getDynamicProperty(PLACED)===true){system.clearRun(timer);return;}
  const dim=world.getDimension('overworld');
  if(!loaded(dim))return;
  world.structureManager.place(STRUCTURE,dim,ORIGIN);
  // The save block used to export the build is not part of the room.
  const marker=dim.getBlock({x:ORIGIN.x,y:ORIGIN.y+1,z:ORIGIN.z});
  if(marker?.typeId==='minecraft:structure_block')marker.setType('minecraft:air');
  world.setDynamicProperty(PLACED,true);
  system.clearRun(timer);
  console.warn(`[Locator Map Deleter] Button room placed at ${ORIGIN.x}, ${ORIGIN.y}, ${ORIGIN.z}`);
 }catch(e){
  retryTick=system.currentTick+200;
  console.warn('[Locator Map Deleter] Button room placement will retry: '+e);
 }
},40);
