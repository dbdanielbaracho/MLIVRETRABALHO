import * as Location from 'expo-location';
export type Coordinates={lat:number;lng:number};
/** Location for check-in/check-out when the person allows it; never blocks the action (15 s). */
export async function optionalCoordinates():Promise<Coordinates|null>{
 let timeout:ReturnType<typeof setTimeout>|undefined;
 try{
  const permission=await Location.requestForegroundPermissionsAsync();if(permission.status!=='granted')return null;
  const current=await Promise.race([Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced}),new Promise<null>(resolve=>{timeout=setTimeout(()=>resolve(null),15000);})]);
  return current?{lat:current.coords.latitude,lng:current.coords.longitude}:null;
 }catch{return null;}
 finally{if(timeout)clearTimeout(timeout);}
}
