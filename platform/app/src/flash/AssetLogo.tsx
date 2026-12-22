export function AssetLogo({id,size}:{id:string;symbol:string;size:number}){
  return <img width={size} height={size} src={'/assets/flash/'+id+'.svg'} alt="" />;
}
