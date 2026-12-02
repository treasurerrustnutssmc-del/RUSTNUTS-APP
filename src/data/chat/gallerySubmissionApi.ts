import { GallerySubmissionError, type GalleryAttempt, type GalleryReceipt, type GalleryUploadItem } from '../../domain/gallerySubmission';
import { friendlyError } from '../friendlyError';

export function galleryPayload(attempt: GalleryAttempt) {
  return { p_ride: attempt.rideId, p_caption: attempt.caption.trim(), p_website_ok: !!attempt.websiteOk, p_consent: !!attempt.consent,
    p_items: attempt.items.map(item => ({ kind:item.kind,path:item.path,poster_path:item.poster_path,width:item.width,height:item.height,duration_ms:item.duration_ms })) };
}
export type GallerySubmissionFunctions = {
  submit_gallery_batch: { Args: { p_request:string; p_ride:string|null; p_caption:string; p_website_ok:boolean; p_consent:boolean; p_items:GalleryUploadItem[] }; Returns:GalleryReceipt };
};
export interface GallerySubmissionClient {
  rpc(name:'submit_gallery_batch',args:GallerySubmissionFunctions['submit_gallery_batch']['Args']):PromiseLike<{data:GalleryReceipt|null;error:{code?:string;message?:string}|null}>;
}

/** The same RPC both publishes a new batch and reconciles an immutable uncertain request. */
export async function submitGalleryBatch(client:GallerySubmissionClient,attempt:GalleryAttempt):Promise<GalleryReceipt> {
  try {
    const {data,error}=await client.rpc('submit_gallery_batch',{p_request:attempt.requestId,...galleryPayload(attempt)});
    if(error){
      const code=error.code??'';
      const refused=code==='P0001'||code==='42501'||/^(22|23|40)/.test(code)||/^PGRST[123]/.test(code);
      throw new GallerySubmissionError(code==='PGRST202'?'Gallery retries aren’t available yet. Try again later.':friendlyError(error).message,refused?'refused':'uncertain');
    }
    if(!data||!Number.isInteger(data.count)||data.count!==attempt.items.length)throw new GallerySubmissionError('Couldn’t confirm this upload.','uncertain');
    return data;
  } catch(error){
    if(error instanceof GallerySubmissionError)throw error;
    throw new GallerySubmissionError('Couldn’t confirm this upload. Check your connection and try again.','uncertain');
  }
}
