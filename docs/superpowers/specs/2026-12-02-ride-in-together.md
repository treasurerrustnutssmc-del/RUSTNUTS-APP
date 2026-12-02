# Ride in together

A member opens a future ride, taps Ride in together and offers a public meeting place and local departure time. Another eligible member sees the host and details, taps Meet you there and can leave. The host can call off the meet-up. A called-off meet-up remains identifiable to its participants. Joining does not change the official ride RSVP, briefing or crew. No Road Captain task, device-location tracking, automated messaging or new account type.

Use the existing approved-member gate and ride visibility. An offer is scoped to a single ride. Hosting and joining close at departure or earlier if the ride is cancelled, postponed or no longer accepting pre-ride arrangements. For a timed ride, require a future departure before the scheduled ride start. For an all-day ride use the existing Melbourne end-of-first-day boundary. Show the date explicitly so a day-before start and an all-day calendar entry are unambiguous. Validate at the database boundary. A repeated tap or network retry must not create another attendance or offer. Use the member's display name and the public location they supply. The current ride should remain usable if the meetup service cannot be reached.

This is the member-to-member offer only. Buddy matching for first-time guests is a separate proposal. Build on an isolated branch with demo and live-config checks, using synthetic fixtures.

Only the host can read the full list of members who have joined. Other members see their own participation. If a spot disappears between a member opening it and tapping to join, explain the result on the screen. Below the ride details and the meet-up form, reserve space for the existing draggable ride-comms and emergency controls. A long stack scrolls within that space.
