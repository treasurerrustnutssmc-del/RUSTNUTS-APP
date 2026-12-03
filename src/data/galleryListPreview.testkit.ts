import type { ChatData } from './chat/demoChatActions';

/** Opt-in isolated preview fixture only. Nothing in the app imports this module. */
export function galleryListPreview(seed:ChatData,count=600):ChatData{
 const original=seed.gallery?.find(item=>item.kind==='photo'&&item.rideId&&!item.removedAt);
 if(!original)throw new Error('The preview needs an existing synthetic ride photo.');
 return {...seed,gallery:[...(seed.gallery??[]),...Array.from({length:count},(_,index)=>({
  ...original,id:`gallery-list-preview-${String(index+1).padStart(4,'0')}`,
  caption:`Gallery list preview ${String(index+1).padStart(4,'0')}`,
  createdAt:new Date(Date.parse(original.createdAt)+(index+1)*1000).toISOString(),
  websiteOk:false,onWebsite:false,
 }))]};
}
