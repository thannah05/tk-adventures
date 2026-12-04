/* Verified clubs, club-hosted events, and event organizers near the four researched destinations.
   Every club and every date below was checked against the club's own site, its event page, or the
   event operator's published schedule on December 4, 2026. Nothing is estimated. If a club's 2027 dates
   are not posted, the entry says so instead of listing a date.
   kind: "Club" = member club; "Event organizer" = a company or nonprofit that runs events (not a member club);
   "Park and event host" = an off-road park that publishes its own event calendar.
   lat/lon is where the club meets or where its listed events are held, and drives the distance filter. */
window.TT_CLUBS = (function () {
  var CHECKED = "December 4, 2026";
  var JJ = "https://jeepjamboreeusa.com/tripsregister/";
  var LIST = [
    /* ---------- Ouray area ---------- */
    {
      id: "cl-ws4w", name: "Western Slope 4 Wheelers", kind: "Club", where: "Montrose, CO", lat: 38.4783, lon: -107.8762,
      about: "Family-oriented 4x4 club founded in 1998. Meets the first Tuesday of each month at 6:00 p.m. at the Lion's Clubhouse, 602 N Nevada, Montrose, and maintains 19 adopted trails in the San Juan Mountains and the Montrose area.",
      url: "https://ws4w.com/", datesUrl: "https://ws4w.com/?page_id=3640", datesLabel: "Club event calendar",
      events: [
        { name: "Monthly club dinner (Stone house)", start: "2026-12-28", text: "Mon, Dec 28, 2026 · 6:00 p.m." },
        { name: "Club meeting (Lion's Clubhouse, Montrose)", start: "2027-01-05", text: "Tue, Jan 5, 2027 · 6:00 p.m." },
        { name: "Club holiday dinner and gift exchange (meet at the Bridges)", start: "2027-01-17", text: "Sun, Jan 17, 2027 · 10:30 a.m." },
        { name: "Club meeting (Lion's Clubhouse, Montrose)", start: "2027-02-02", text: "Tue, Feb 2, 2027 · 6:00 p.m." }
      ],
      note: "The club calendar lists meetings and dinners through July 2027. Trail runs are not on the posted calendar yet."
    },
    {
      id: "cl-imogene", name: "Imogene Pass Run", kind: "Event organizer", where: "Ouray to Telluride, CO", lat: 38.0228, lon: -107.6714,
      about: "Annual 17.1-mile mountain race from Ouray over 13,114-ft Imogene Pass to Telluride. The official site lists 200 or more volunteers and supports local trail groups.",
      url: "https://live-raceresults.com/imogene/", datesUrl: "https://live-raceresults.com/imogene/", datesLabel: "Official race site",
      events: [{ name: "54th Annual Imogene Pass Run", start: "2027-09-11", text: "Sat, Sep 11, 2027 · starts in Ouray" }],
      note: "Race, not a driving event. Imogene Pass Road sees heavy foot traffic that day."
    },
    {
      id: "cl-jj-ouray", name: "Jeep Jamboree USA, Ouray", kind: "Event organizer", where: "Ouray, CO", lat: 38.02003, lon: -107.67388,
      about: "Guided Jeep trail event run by Jeep Jamboree USA (a company, not a member club). Staging is one block north of Twin Peaks Lodge on 4th Avenue.",
      url: "https://jeepjamboreeusa.com/", datesUrl: JJ, datesLabel: "Jeep Jamboree 2027 schedule",
      events: [{ name: "40th Ouray Jeep Jamboree", start: "2027-09-23", text: "Thu to Sat, Sep 23 to 25, 2027", note: "Registration opens Dec 9, 2026 at 11 a.m. Pacific" }]
    },
    {
      id: "cl-cofa", name: "Christian Outdoor Fellowship of America (COFA)", kind: "Club", where: "Lake City, CO (Alpine Loop)", lat: 38.0297, lon: -107.3137,
      about: "Faith-based outdoor ministry (501(c)(3)). Participation is subject to its Statement of Faith and Code of Conduct, per the event page. Rides OHVs and 4x4s around Lake City and the Alpine Loop.",
      url: "https://cofausa.org/", datesUrl: "https://cofausa.org/civicrm/event/info/?id=441&reset=1", datesLabel: "COFA event page",
      events: [{ name: "COFA National Off-Road Ride, Lake City", start: "2027-08-27", text: "Fri to Sun, Aug 27 to 29, 2027", note: "$75 suggested donation per person; pay by Aug 1" }]
    },

    /* ---------- Moab ---------- */
    {
      id: "cl-rr4w", name: "Red Rock 4-Wheelers", kind: "Club", where: "Moab, UT", lat: 38.5733, lon: -109.5498,
      about: "Moab's 4x4 club, active for more than 60 years. It runs the Easter Jeep Safari, the Labor Day Campout, and a monthly trail run, and works on trail maintenance and land-use access.",
      url: "https://www.rr4w.com/", datesUrl: "https://www.rr4w.com/events.cfm", datesLabel: "RR4W events page",
      events: [
        { name: "Easter Jeep Safari 2027", start: "2027-03-20", text: "Sat, Mar 20 to Sun, Mar 28, 2027", note: "Registration is by profile on rr4w.com; the opening date is posted on the club's home page" }
      ],
      pending: ["2027 Labor Day Campout: date and registration details are listed by the club as pending.", "Trail of the Month: the club says it usually runs on the 3rd Saturday of each month; specific 2027 dates are not posted."]
    },
    {
      id: "cl-jj-moab", name: "Jeep Jamboree USA, Moab", kind: "Event organizer", where: "Moab, UT", lat: 38.5733, lon: -109.5498,
      about: "Guided Jeep events run by Jeep Jamboree USA (a company, not a member club). These are separate from the Red Rock 4-Wheelers' Safari trails.",
      url: "https://jeepjamboreeusa.com/", datesUrl: JJ, datesLabel: "Jeep Jamboree 2027 schedule",
      events: [
        { name: "Easter Jeep Safari Night Run", start: "2027-03-22", text: "Mon, Mar 22, 2027" },
        { name: "Easter Jeep Safari Night Run", start: "2027-03-24", text: "Wed, Mar 24, 2027" },
        { name: "Moab XTREME with Casey Currie", start: "2027-09-23", text: "Thu to Sun, Sep 23 to 26, 2027" },
        { name: "29th Moab Jeep Jamboree", start: "2027-10-28", text: "Thu to Sat, Oct 28 to 30, 2027" }
      ]
    },

    /* ---------- Palo Duro / Amarillo ---------- */
    {
      id: "cl-jec", name: "Jeep Exclusive Club of Amarillo", kind: "Club", where: "Amarillo, TX", lat: 35.2220, lon: -101.8313,
      about: "Registered 501(c)(7) club founded in the late 1980s. Meets the first Monday of every month at the Elks Lodge (9th Avenue and Clyde Street): meet and greet 7:00 p.m., meeting 7:30 p.m. Hosts the annual Palo Duro Challenge.",
      url: "https://www.jeepexclusive.org/", datesUrl: "https://www.jeepexclusive.org/", datesLabel: "Club site",
      events: [{ name: "Monthly meeting, Elks Lodge (club's stated first-Monday schedule)", start: "2026-12-07", text: "Mon, Dec 7, 2026 · 7:00 p.m. meet and greet" }],
      pending: ["2027 Palo Duro Challenge: the club site still shows the 2026 itinerary (Sep 24 to 26, 2026); 2027 dates are not posted."]
    },
    {
      id: "cl-jj-paloduro", name: "Jeep Jamboree USA, Palo Duro", kind: "Event organizer", where: "Amarillo and Figure 3 Ranch, TX", lat: 35.1883, lon: -101.9278,
      about: "Guided Jeep event in Palo Duro Canyon on private Figure 3 Ranch land, run by Jeep Jamboree USA. Registration is at Texas Dodge Chrysler Jeep in Amarillo. The Jeep Exclusive Club's history page says its founder helped set the event up.",
      url: "https://jeepjamboreeusa.com/", datesUrl: "https://jeepjamboreeusa.com/pdfs/palo-duro-2027.pdf", datesLabel: "Palo Duro 2027 event sheet (PDF)",
      events: [{ name: "39th Palo Duro Jeep Jamboree", start: "2027-04-22", text: "Thu to Sat, Apr 22 to 24, 2027", note: "Registration and vehicle check Thu Apr 22, 3 to 5 p.m." }]
    },
    {
      id: "cl-merus", name: "MERUS Adventure Park", kind: "Park and event host", where: "Claude, TX (Palo Duro Canyon)", lat: 34.9541, lon: -101.4687,
      about: "Private off-road park at 4510 County Road 9, Claude, about 35 minutes southeast of Amarillo. Publishes its own event and training calendar. Full-size 4x4s only; no ATVs or UTVs.",
      url: "https://merusadventure.com/", datesUrl: "https://merusadventure.com/events/", datesLabel: "MERUS event calendar",
      events: [
        { name: "STAGE5 Intro Course (listed as sold out)", start: "2026-12-05", text: "Sat, Dec 5 to Sun, Dec 6, 2026" },
        { name: "Polar Run 2027", start: "2027-01-01", text: "Fri, Jan 1, 2027" },
        { name: "STAGE5 Intro Course", start: "2027-02-20", text: "Sat, Feb 20 to Sun, Feb 21, 2027" },
        { name: "STAGE5 Advanced Course", start: "2027-04-17", text: "Sat, Apr 17 to Sun, Apr 18, 2027" },
        { name: "AdventureHER (women-led off-road weekend)", start: "2027-04-29", text: "Thu, Apr 29 to Sun, May 2, 2027" },
        { name: "GOA GEAR Summit", start: "2027-05-21", text: "Fri, May 21 to Sun, May 23, 2027", note: "The whole park is reserved for this event" },
        { name: "MERUS Marathon and Ultra", start: "2027-09-17", text: "Fri, Sep 17, 2027" }
      ]
    },

    /* ---------- Hot Springs ---------- */
    {
      id: "cl-jj-hs", name: "Jeep Jamboree USA, Hot Springs", kind: "Event organizer", where: "Hot Springs Off-Road Park, AR", lat: 34.5362, lon: -92.9669,
      about: "Guided Jeep event at Hot Springs Off-Road Park (2100 Mill Creek Rd) across the park's Badge of Honor trails, run by Jeep Jamboree USA. Local coordinators are listed as Kate and Matt Knox.",
      url: "https://jeepjamboreeusa.com/", datesUrl: "https://jeepjamboreeusa.com/pdfs/hot-springs-2027.pdf", datesLabel: "Hot Springs 2027 event sheet (PDF)",
      events: [{ name: "32nd Hot Springs Jeep Jamboree", start: "2027-03-10", text: "Wed to Fri, Mar 10 to 12, 2027", note: "Registration and vehicle check Wed Mar 10, 4 to 7 p.m." }]
    },
    {
      id: "cl-hsjf", name: "Hot Springs Jeep Fest", kind: "Event organizer", where: "Downtown Hot Springs, AR", lat: 34.5037, lon: -93.0552,
      about: "Annual community Jeep event (5th annual in 2027) with a poker run, downtown cruise, guided trail rides, and Friday meet and greet. It benefits Tri-Lakes CASA.",
      url: "https://hotspringsjeepfest.com/", datesUrl: "https://hotspringsjeepfest.com/", datesLabel: "Jeep Fest site",
      events: [{ name: "5th Annual Hot Springs Jeep Fest", start: "2027-04-30", text: "Fri, Apr 30 to Sun, May 2, 2027", note: "Full schedule is marked 'coming soon' on the event site" }]
    },
    {
      id: "cl-lsjc", name: "Lone Star Jeep Club", kind: "Club", where: "Dallas-Fort Worth, TX club; event at Hot Springs Off-Road Park, AR", lat: 34.5362, lon: -92.9669,
      about: "Family-oriented, DFW-based Jeep club established in 1997 (Texas 501(c)(7)). Its annual Fun-Run at Hot Springs Off-Road Park raises money for Arkansas Children's Hospital Camp Sunshine. The club is based in Texas; only this Arkansas event is listed here.",
      url: "https://www.lsjc.org/", datesUrl: "https://www.lsjc.org/event-details-registration/fun-run-hot-springs-orv-park-2027", datesLabel: "Fun Run 2027 event page",
      events: [{ name: "Fun Run, Hot Springs ORV Park", start: "2027-05-15", text: "Sat, May 15, 2027 · 8:00 a.m. to 6:30 p.m." }]
    },
    {
      id: "cl-hsorp", name: "Hot Springs Off-Road Park", kind: "Park and event host", where: "Hot Springs, AR", lat: 34.5362, lon: -92.9669,
      about: "Off-road park at 2100 Mill Creek Rd with marked trails for 4x4s, ATVs, and dirt bikes, and a seasonal event calendar.",
      url: "https://hotspringsoffroadpark.com/", datesUrl: "https://koa.com/campgrounds/hot-springs-national-park/events/madness-in-may-run-hot-springs-off-road-park_6dceddb3-d2be-4eed-bcda-0c7dac2f3566/", datesLabel: "Hot Springs National Park KOA event listing",
      events: [{ name: "Madness in May Run", start: "2027-05-29", text: "Sat, May 29 to Mon, May 31, 2027", note: "Dates come from the Hot Springs National Park KOA event listing" }],
      pending: ["The park's own events page still lists its 2026 calendar, so other 2027 park events are not confirmed."]
    }
  ];
  /* Candidates checked and left out because current 2027 dates or the club itself could not be confirmed. */
  var DROPPED = [
    "The Wild Bunch 4x4 Club (Montrose, CO): only a directory listing and a Facebook page; no verifiable calendar.",
    "Arkansas Jeep Owners Society: only older forum posts about monthly rides; no current calendar found.",
    "Flatland Offroad (Amarillo): only Reddit mentions.",
    "Quad State Jeep Club (Hot Springs Off-Road Park): only a 2026 date on the park page."
  ];
  return { list: LIST, dropped: DROPPED, checked: CHECKED, today: "2026-12-04" };
})();
