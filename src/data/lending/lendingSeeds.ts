import type { LendingItem } from '../../domain/lending';
import { emptyLendingDemoState } from './lendingDemo';

/** Fictional offers only: a borrower must complete every consent step in the demo too. */
export function lendingDemoSeed(now:string) {
  const state=emptyLendingDemoState();
  const item=(id:string,ownerId:string,title:string,description:string,area:string,category:LendingItem['category'],audienceChapterId:string|null):LendingItem=>({
    id,ownerId,title,description,area,category,audienceChapterId,state:'listed',revision:1,createdAt:now,updatedAt:now,takenDownAt:null,
  });
  state.items=[
    item('lending-demo-wrench','m-spanner','Torque wrench and socket kit','One case with the wrench and sockets. Borrow the complete kit; agree the condition before collecting.','Sunshine','tools','ch-west'),
    item('lending-demo-camping','m-torque','Two-person tent for the weekend ride','Tent, poles and pegs travel together as one kit. Please return it dry.','Geelong','camping',null),
    item('lending-demo-radio','m-smokey','Handheld radio with charger','One radio and charger. Arrange collection directly if private messages are available to you.','Preston','radio','ch-north'),
  ];
  return state;
}
