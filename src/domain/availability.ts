import { isApprovedMember } from './access';
import { memberProblem, trimWords, type Block } from './chat';
import { postingRulesProblem } from './postingRules';
import type { Member } from './types';

export const AVAILABILITY_KINDS = ['ride','help','social'] as const;
export type AvailabilityKind = typeof AVAILABILITY_KINDS[number];
export const AVAILABILITY_LABELS:Record<AvailabilityKind,string> = {ride:'Up for a ride',help:'Can lend a hand',social:'Up for a catch-up'};
export const AVAILABILITY_HOURS = [1,4,24] as const;
export interface AvailabilityInput { kind:AvailabilityKind; note:string; audienceChapterId:string|null; durationHours:number }
export interface AvailabilityNote { ownerId:string;kind:AvailabilityKind;note:string;audienceChapterId:string|null;startedAt:string;expiresAt:string;endedAt:string|null;revision:number }
export interface AvailabilityApi { list():Promise<AvailabilityNote[]>;save(input:AvailabilityInput,expectedRevision:number):Promise<AvailabilityNote>;end(expectedRevision:number):Promise<AvailabilityNote> }
export const AVAILABILITY_CHANGED='Your availability changed. Refresh before trying again.';
export const AVAILABILITY_ACCOUNT='Your account changed. Reopen Availability before trying again.';
export const AVAILABILITY_ACTIVE='End your current availability before posting another note.';
export const AVAILABILITY_AUDIENCE='Choose your chapter or the whole club.';
export const AVAILABILITY_DURATION='Choose 1, 4 or 24 hours.';

export function availabilityProblem(me:Member|null,input:AvailabilityInput):string|null {
 const access=memberProblem(me);if(access||!me)return access;
 if(!(AVAILABILITY_KINDS as readonly unknown[]).includes(input.kind))return 'Choose what you are available for.';
 if(typeof input.note!=='string'||!trimWords(input.note))return 'Add a short availability note.';
 if([...trimWords(input.note)].length>160)return 'Keep the note to 160 characters at most.';
 if(input.audienceChapterId!==null&&input.audienceChapterId!==me.chapterId)return AVAILABILITY_AUDIENCE;
 if(!(AVAILABILITY_HOURS as readonly number[]).includes(input.durationHours))return AVAILABILITY_DURATION;
 return postingRulesProblem(me);
}
export const availabilityActive=(note:AvailabilityNote,now:string):boolean=>note.endedAt===null&&Date.parse(note.expiresAt)>Date.parse(now)&&Date.parse(note.startedAt)<=Date.parse(now);
export function canReadAvailability(viewer:Member|null,note:AvailabilityNote,owner:Member|undefined,blocks:readonly Block[],now:string):boolean {
 if(!isApprovedMember(viewer))return false;
 if(viewer.id===note.ownerId)return true;
 if(!owner||owner.id!==note.ownerId||!isApprovedMember(owner)||!availabilityActive(note,now))return false;
 if(note.audienceChapterId!==null&&(note.audienceChapterId!==viewer.chapterId||note.audienceChapterId!==owner.chapterId))return false;
 return !blocks.some(b=>b.blockerId===viewer.id&&b.blockedId===owner.id||b.blockerId===owner.id&&b.blockedId===viewer.id);
}
