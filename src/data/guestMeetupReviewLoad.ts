/** Photos are an optional extension; a failed photo RPC must not disable meet-up operations. */
export async function loadGuestMeetupReviewParts<T, U, V>(review: () => Promise<T[]>, meetings: () => Promise<U[]>, photos: () => Promise<V[]>) {
  const [reviews, offers, pictureResult] = await Promise.all([
    review(), meetings(), photos().then(pictures => ({ pictures, photosFailed: false }), () => ({ pictures: [] as V[], photosFailed: true })),
  ]);
  return { reviews, meetings: offers, ...pictureResult };
}
