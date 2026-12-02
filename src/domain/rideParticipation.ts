import type { ParticipationDeclaration, ParticipationRole } from './participationContract';

/** A wording change needs a new version in the app and in the immutable server terms. */
export const TERMS_VERSION = '2026-12-02.2';
type Seat = ParticipationDeclaration['seat'];
type Section = { heading: string; text: string };

const risks: Section = {
  heading: 'What can happen',
  text: 'Traffic, loose gravel, wet roads, poor visibility and sudden stops can cause a collision or a fall. Riders and passengers can suffer serious injury or death. Hear the ride briefing and ask the Road Captain about hazards, stops and the regroup point before leaving.',
};
const choices: Section = {
  heading: 'If plans change',
  text: 'I can decline to start, skip a leg or leave the ride. If we get separated, we will meet at the agreed regroup point. I can report a hazard, injury or concern to the Road Captain or ride desk when it is safe. In an emergency, call 000.',
};
const adultRights: Section = {
  heading: 'My responsibility',
  text: 'I take responsibility for my own conduct and for harm to the extent I cause it. The club and other people remain responsible for their own conduct. I keep my legal rights, including any rights and remedies the law says cannot be excluded.',
};
const guardianRights: Section = {
  heading: 'Permission for this child',
  text: 'I am 18 or older and have authority to give permission for the named child to travel as a passenger on this ride. I have involved the child in the decision in a way that suits their age and ability. They can decline or change their mind, through words, gestures or behaviour. The child keeps all their legal rights. This permission does not waive a claim by the child.',
};
const rider: Section = {
  heading: 'My ride',
  text: 'I am 18 or older. I will ride within my licence conditions on a registered, roadworthy motorcycle. I will wear a fastened, approved helmet and follow the road rules. I decide my own speed, spacing, turns and overtaking. I will only follow a signal or the group when safe and lawful. Before carrying a passenger I will check my licence, their seat and their helmet.',
};
const adultPassenger: Section = {
  heading: 'As a passenger',
  text: 'I am 18 or older and am signing for myself. I will wear a fastened, approved helmet and agree how to tell the rider I need to stop. The road rules still apply when we ride with a group. I can speak up or ask the rider to pull over safely at any time.',
};
const childPassenger: Section = {
  heading: 'Travelling with the rider',
  text: 'I have checked with the rider that their licence allows them to carry the child in the selected seat. The child has a correctly fitted, approved helmet that will be fastened. The road rules still apply. The rider and I have checked how the child shows discomfort or distress and how to stop safely. If the child cannot travel safely or shows they do not want to go, they will stay off the bike.',
};
const pillion: Section = {
  heading: 'Pillion seat',
  text: 'In Victoria, a pillion passenger must be at least eight. They sit behind the rider, facing forward, with a leg on each side and both feet on the passenger foot pegs. The rider must be permitted to carry a pillion.',
};
const sidecar: Section = {
  heading: 'Sidecar seat',
  text: 'In Victoria, a child under eight can travel in a sidecar. The passenger must be able to sit safely in the sidecar and remain safely seated during the ride. The sidecar must only carry the number of passengers it is designed to carry. The rider must be permitted to carry a sidecar passenger.',
};

export function participationSections(role: ParticipationRole, seat: Seat): Section[] {
  if (role === 'adult_rider') return [risks, rider, choices, adultRights];
  const sections = [risks, role === 'guardian' ? childPassenger : adultPassenger];
  if (seat !== null) sections.push(seat === 'sidecar' ? sidecar : pillion);
  return [...sections, choices, role === 'guardian' ? guardianRights : adultRights];
}

export function acknowledgementLabels(role: ParticipationRole): { key: string; label: string }[] {
  return [
    { key: 'risks', label: 'I have read the ride details and understand the risks described here.' },
    { key: 'own_choices', label: 'I understand that participation is voluntary and how to stop, regroup or get help.' },
    ...(role === 'guardian' ? [
      { key: 'guardian_permission', label: 'I have authority to give permission and agree to the passenger arrangements for this child.' },
      { key: 'child_assent', label: 'I checked the child’s wishes in a way that suits their age and ability. They appear willing and comfortable. I will respect any sign that they decline or want to stop.' },
    ] : [
      { key: 'own_conduct', label: 'I agree to the responsibilities described here for my role.' },
    ]),
    { key: 'signature', label: 'I am signing electronically with my own name for this ride.' },
  ];
}

export function passengerProblem(ageBand: ParticipationDeclaration['ageBand'], seat: Seat): string | null {
  if (!seat) return 'Choose the passenger’s seat.';
  if (ageBand === 'under_8' && seat === 'pillion') return 'In Victoria a child under eight can only travel in a sidecar. Speak to the ride desk if you need another arrangement.';
  return null;
}

function isFilled(value: string, max: number): boolean {
  return typeof value === 'string' && !!value.trim() && value.trim().length <= max && !/\p{Cc}/u.test(value);
}

function validPhone(phone: string): boolean {
  return /^[+]?[\d ()-]{6,29}$/.test(phone) && /^\d{6,15}$/.test(phone.replace(/\D/g, ''));
}

export function participationDetailsProblem(form: ParticipationDeclaration): string | null {
  if (!['adult_rider', 'adult_pillion', 'guardian'].includes(form.role)) return 'Choose who is taking part.';
  if (!isFilled(form.participantName, 120)) return 'Enter the participant’s name (up to 120 characters).';
  if (!isFilled(form.signerName, 120)) return 'Enter your name to sign (up to 120 characters).';
  if (form.role === 'guardian') {
    if (form.ageBand !== 'under_8' && form.ageBand !== '8_to_17') return 'Choose the child’s age group on the day of the ride.';
    if (!isFilled(form.guardianRelationship, 80)) return 'Enter your relationship to the child (up to 80 characters).';
  } else {
    if (form.ageBand !== 'adult') return 'An adult must be 18 or older on the day of the ride.';
    if (form.signerName.trim() !== form.participantName.trim() || form.guardianRelationship !== '') return 'Each adult must sign for themselves.';
  }
  if (form.role === 'adult_rider') {
    if (form.seat !== null) return 'A rider signs for themselves. Each passenger needs a separate declaration.';
  } else {
    if (form.seat !== 'sidecar' && form.seat !== 'pillion') return 'Choose the passenger’s seat.';
    const seatProblem = passengerProblem(form.ageBand, form.seat);
    if (seatProblem) return seatProblem;
  }
  if (typeof form.contact !== 'string') return 'Enter a phone number or leave the field empty.';
  const phone = form.contact.trim();
  if (phone && !validPhone(phone))
    return 'Enter a phone number with 6 to 15 digits, or leave it empty.';
  if (form.bikeRegistration !== undefined && form.bikeRegistration !== '') {
    if (form.role !== 'adult_rider') return 'Only the rider enters the bike registration.';
    if (!isFilled(form.bikeRegistration, 12)) return 'Keep the bike registration to one line of up to 12 characters.';
  }
  const { emergencyName = '', emergencyPhone = '' } = form;
  if (emergencyName !== '' || emergencyPhone !== '') {
    if (!isFilled(emergencyName, 120)) return 'Enter the emergency contact’s name (up to 120 characters) or clear both emergency contact fields.';
    if (typeof emergencyPhone !== 'string' || !validPhone(emergencyPhone.trim())) return 'Enter the emergency contact’s phone number with 6 to 15 digits or clear both emergency contact fields.';
  }
  return null;
}

export function participationProblem(form: ParticipationDeclaration): string | null {
  const detailProblem = participationDetailsProblem(form);
  if (detailProblem) return detailProblem;
  const expected = acknowledgementLabels(form.role);
  if (!Array.isArray(form.acknowledgements) || expected.length !== form.acknowledgements.length || !expected.every(item => form.acknowledgements.includes(item.key)))
    return 'Read and confirm each statement before signing.';
  return null;
}
