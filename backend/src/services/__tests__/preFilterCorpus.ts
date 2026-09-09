/**
 * Production-safety corpus for the email pre-filter.
 *
 * The pre-filter is the only thing standing between a full mailbox scan — Spam,
 * Promotions and Trash included — and a paid LLM call. Two failure modes matter,
 * and they pull in opposite directions:
 *
 *   FALSE POSITIVE (expect=false, got true)  → burns Groq tokens on junk.
 *   FALSE NEGATIVE (expect=true, got false)  → a real interview is silently lost.
 *
 * Cases are drawn from the shapes that actually arrive: Indian job portals
 * (Naukri, Shine, Foundit, Internshala), global boards (LinkedIn, Indeed,
 * Glassdoor), ATS platforms, plus ordinary personal and transactional mail.
 * Several are deliberately adversarial — promotional blasts written in the exact
 * language of a genuine shortlisting.
 */

export interface CorpusCase {
  id: string;
  /** true = must reach Groq. false = must never reach Groq. */
  expect: boolean;
  group: string;
  subject: string;
  from: string;
  body: string;
}

export const CORPUS: CorpusCase[] = [
  // ══════════════ MUST NOT REACH GROQ — job-board marketing ══════════════
  {
    id: 'promo-01', expect: false, group: 'job-board blast',
    subject: 'You have been shortlisted for 12 jobs!',
    from: 'alerts@naukri.com',
    body: 'Great news! You are shortlisted for 12 jobs matching your profile. Apply now to increase your chances. Unsubscribe from job alerts.',
  },
  {
    id: 'promo-02', expect: false, group: 'job-board blast',
    subject: '23 new jobs matching your profile',
    from: 'jobalerts@indeed.com',
    body: '23 new jobs posted this week. View all jobs. Based on your recent searches.',
  },
  {
    id: 'promo-03', expect: false, group: 'job-board blast',
    subject: 'Recruiters are looking for you',
    from: 'noreply@shine.com',
    body: '5 recruiters viewed your profile this week. Upgrade your profile to get noticed by more employers.',
  },
  {
    id: 'promo-04', expect: false, group: 'adversarial promo',
    subject: 'Shortlisted! Book your slot now',
    from: 'promo@jobportal.example',
    body: 'You have been shortlisted for 40 openings. Book your slot now before they fill up. Explore jobs. Unsubscribe from job alerts.',
  },
  {
    id: 'promo-05', expect: false, group: 'upsell',
    subject: 'Improve your resume today',
    from: 'services@monsterindia.com',
    body: 'Professional resume writing services. Boost your profile visibility and get 3x more recruiter views.',
  },
  {
    id: 'promo-06', expect: false, group: 'job-board blast',
    subject: 'Jobs you may be interested in',
    from: 'jobs-listings@linkedin.com',
    body: '10 new jobs for you based on your profile. See all recommended jobs.',
  },
  {
    id: 'promo-07', expect: false, group: 'upsell',
    subject: 'Your profile is 60% complete',
    from: 'noreply@foundit.in',
    body: 'Complete your profile to appear in more recruiter searches. Profile completion boosts visibility.',
  },
  {
    id: 'promo-08', expect: false, group: 'job-board blast',
    subject: 'Internship alert: 15 new internships',
    from: 'alerts@internshala.com',
    body: '15 new internships matching your preferences. Apply now to these openings.',
  },
  {
    id: 'promo-09', expect: false, group: 'upsell',
    subject: 'Get Naukri Premium at 40% off',
    from: 'offers@naukri.com',
    body: 'Premium membership gives you priority applications. Limited time discount. Buy now.',
  },
  {
    id: 'promo-10', expect: false, group: 'adversarial promo',
    subject: 'Congratulations! Interview opportunity awaits',
    from: 'noreply@jobsite.example',
    body: 'Congratulations! You match 30 jobs. Recruiters are hiring now. Apply now to schedule interviews. Unsubscribe from job alerts.',
  },
  {
    id: 'promo-11', expect: false, group: 'job-board blast',
    subject: 'Weekly job digest',
    from: 'digest@timesjobs.com',
    body: 'This week: 45 new jobs in Mumbai. View all openings. Job alert settings.',
  },
  {
    id: 'promo-12', expect: false, group: 'upsell',
    subject: 'Free resume review',
    from: 'career@glassdoor.com',
    body: 'Get a free resume review from our experts and improve your profile score.',
  },
  {
    id: 'promo-13', expect: false, group: 'adversarial promo',
    subject: 'Your application was viewed by 8 recruiters',
    from: 'noreply@apna.co',
    body: '8 recruiters viewed your application. Upgrade to premium to contact them directly.',
  },
  {
    id: 'promo-14', expect: false, group: 'job-board blast',
    subject: 'Hiring challenge: win prizes',
    from: 'contests@hackerearth-marketing.example',
    body: 'Join our hiring challenge and win prizes. 200 companies are participating. Register now.',
  },
  {
    id: 'promo-15', expect: false, group: 'job-board blast',
    subject: 'Similar jobs you might like',
    from: 'no-reply@freshersworld.com',
    body: 'Recommended jobs near you. 18 openings for freshers. Apply now to all.',
  },

  // ══════════════ MUST NOT REACH GROQ — ordinary noise ══════════════
  {
    id: 'noise-01', expect: false, group: 'transactional',
    subject: 'Your order has shipped',
    from: 'ship-confirm@amazon.in',
    body: 'Your package arrives Friday, 31 July. Track your order here.',
  },
  {
    id: 'noise-02', expect: false, group: 'transactional',
    subject: 'Your invoice for July 2026',
    from: 'billing@digitalocean.com',
    body: 'Invoice #4432 is ready. Amount due 28-07-2026. View invoice.',
  },
  {
    id: 'noise-03', expect: false, group: 'marketing',
    subject: 'Our cocoa collection is 40% off',
    from: 'deals@chocolateshop.com',
    body: 'Rich cocoa blends, limited time offer. Shop now. Unsubscribe.',
  },
  {
    id: 'noise-04', expect: false, group: 'marketing',
    subject: 'Whoa — your weekend deals are here',
    from: 'news@retailstore.com',
    body: 'Whoa, what a sale! Up to 70% off this weekend only.',
  },
  {
    id: 'noise-05', expect: false, group: 'spam',
    subject: 'Congratulations! You have been selected',
    from: 'winner@lottery.example',
    body: 'You are selected for an exclusive offer today. Act now to claim your prize.',
  },
  {
    id: 'noise-06', expect: false, group: 'spam',
    subject: 'Your loan application is approved',
    from: 'noreply@quickloans.example',
    body: 'Your loan application has been approved. Great opportunity, apply before 30-07-2026. Unsubscribe.',
  },
  {
    id: 'noise-07', expect: false, group: 'personal',
    subject: 'Quinoa bowls for Monday',
    from: 'chef@foodblog.com',
    body: 'Try our quinoa recipe. Dinner at 7:00 PM on Monday.',
  },
  {
    id: 'noise-08', expect: false, group: 'personal',
    subject: 'Dentist appointment reminder',
    from: 'reception@smiledental.com',
    body: 'Your appointment is on Monday at 9:00 AM. Join online: https://meet.google.com/xyz-abcd-efg',
  },
  {
    id: 'noise-09', expect: false, group: 'newsletter',
    subject: 'This week in tech hiring',
    from: 'newsletter@techdigest.com',
    body: 'Hiring is up 12%. Recruiters say the role market is hot. Unsubscribe from this newsletter.',
  },
  {
    id: 'noise-10', expect: false, group: 'transactional',
    subject: 'Password reset request',
    from: 'security@github.com',
    body: 'Someone requested a password reset at 14:30 on 27-07-2026. If this was not you, ignore.',
  },
  {
    id: 'noise-11', expect: false, group: 'personal',
    subject: 'Team standup moved',
    from: 'colleague@mycompany.com',
    body: 'Standup moved to 10:00 AM tomorrow. https://meet.google.com/abc-defg-hij',
  },
  {
    id: 'noise-12', expect: false, group: 'marketing',
    subject: 'Webinar: scaling your startup',
    from: 'events@saascompany.com',
    body: 'Join our webinar on 30 July at 5:00 PM. Register now. Unsubscribe from these emails.',
  },
  {
    id: 'noise-13', expect: false, group: 'transactional',
    subject: 'Your subscription receipt',
    from: 'receipts@spotify.com',
    body: 'Receipt for your monthly subscription, charged 27-07-2026.',
  },
  {
    id: 'noise-14', expect: false, group: 'spam',
    subject: 'Casino bonus waiting',
    from: 'promo@casino.example',
    body: 'Claim your bonus now. Limited time. Congratulations, you are selected!',
  },
  {
    id: 'noise-15', expect: false, group: 'personal',
    subject: 'Lunch tomorrow?',
    from: 'friend@gmail.com',
    body: 'Are you free tomorrow at 1 PM? Let me know.',
  },
  {
    id: 'noise-16', expect: false, group: 'newsletter',
    subject: 'Your weekly coding digest',
    from: 'digest@dev.to',
    body: 'Top articles this week on technical topics. Unsubscribe from newsletter.',
  },
  {
    id: 'noise-17', expect: false, group: 'transactional',
    subject: 'Flight booking confirmed',
    from: 'bookings@airline.com',
    body: 'Your flight on 28-07-2026 at 6:00 PM is confirmed. Check in online.',
  },
  {
    id: 'noise-18', expect: false, group: 'marketing',
    subject: 'New course: System Design',
    from: 'courses@edtech.example',
    body: 'Enroll now. Limited time discount on our technical courses. Unsubscribe.',
  },
  {
    id: 'noise-19', expect: false, group: 'spam',
    subject: 'Work from home opportunity',
    from: 'hr@scam.example',
    body: 'Earn money from home. No interview required. Apply now to 100 openings. Unsubscribe.',
  },
  {
    id: 'noise-20', expect: false, group: 'transactional',
    subject: 'Your OTP is 483920',
    from: 'noreply@bank.com',
    body: 'Your one-time password is 483920, valid till 14:35.',
  },

  // ══════════════ MUST REACH GROQ — scheduled interviews ══════════════
  {
    id: 'real-01', expect: true, group: 'scheduled',
    subject: 'test email',
    from: 'Tcet Shastra Coding Club <tcetshastra@gmail.com>',
    body: 'Your interview is scheduled on 28-07-2026 on 6:00 PM\nfor software engineer - II role\nyour meeting link is\nhttps://meet.google.com/sac-itpo-f',
  },
  {
    id: 'real-02', expect: true, group: 'scheduled',
    subject: 'Interview Invitation: Backend Engineer',
    from: 'recruiter@acmecorp.com',
    body: 'We would like to invite you for a technical interview on 4 August 2026 at 3:00 PM IST. Join: https://meet.google.com/abc-defg-hij',
  },
  {
    id: 'real-03', expect: true, group: 'ATS',
    subject: 'Next steps in your application',
    from: 'no-reply@greenhouse.io',
    body: 'Hello, here are the next steps. Unsubscribe from these notifications.',
  },
  {
    id: 'real-04', expect: true, group: 'ATS',
    subject: 'Your application update',
    from: 'notifications@mail.lever.co',
    body: 'An update on your application at Startup Inc.',
  },
  {
    id: 'real-05', expect: true, group: 'scheduled',
    subject: 'Technical round scheduled',
    from: 'talent@startup.io',
    body: 'Your technical round is on Tuesday at 2:00 PM. Zoom link: https://acme.zoom.us/j/123456',
  },
  {
    id: 'real-06', expect: true, group: 'assessment',
    subject: 'Online Assessment for SDE-1',
    from: 'assessments@company.com',
    body: 'Your online assessment must be completed by 30-07-2026. Link: https://company.com/oa/xyz',
  },
  {
    id: 'real-07', expect: true, group: 'assessment',
    subject: 'HackerRank test invitation',
    from: 'noreply@hackerrank.com',
    body: 'You have been invited to take a test. Complete it within 7 days.',
  },
  {
    id: 'real-08', expect: true, group: 'scheduled',
    subject: 'Phone screen confirmation',
    from: 'hr@bigco.com',
    body: 'Your phone screen is confirmed for 29 July 2026 at 11:00 AM.',
  },
  {
    id: 'real-09', expect: true, group: 'scheduled',
    subject: 'Interview reschedule',
    from: 'recruiting@fintech.example',
    body: 'We have rescheduled your interview to 31-07-2026 at 4:30 PM. Teams link: https://teams.microsoft.com/l/meetup-join/abc',
  },
  {
    id: 'real-10', expect: true, group: 'scheduled',
    subject: 'Final round — onsite interview',
    from: 'people@unicorn.example',
    body: 'Your onsite interview is on 5 August at 10:00 AM at our Bangalore office.',
  },
  {
    id: 'real-11', expect: true, group: 'via portal',
    subject: 'Interview Tuesday',
    from: 'recruiter@linkedin.com',
    body: 'Hi Rohan, lets meet Tuesday at 3:00 PM. https://meet.google.com/abc-defg-hij',
  },
  {
    id: 'real-12', expect: true, group: 'assessment',
    subject: 'Coding challenge invitation',
    from: 'noreply@codesignal.com',
    body: 'Complete your coding challenge by 2 August 2026.',
  },
  {
    id: 'real-13', expect: true, group: 'scheduled',
    subject: 'Your OA is scheduled',
    from: 'careers@productco.com',
    body: 'Your OA is on 30-07-2026 at 7:00 PM. Duration 90 minutes.',
  },
  {
    id: 'real-14', expect: true, group: 'scheduled',
    subject: 'Karat interview scheduled',
    from: 'scheduling@karat.com',
    body: 'Your interview is confirmed for 1 August at 9:00 PM IST.',
  },
  {
    id: 'real-15', expect: true, group: 'scheduled',
    subject: 'Virtual onsite — final loop',
    from: 'recruiter@enterprise.example',
    body: 'Your virtual onsite is on 6 August 2026, starting 10:00 AM. Webex: https://enterprise.webex.com/meet/abc',
  },

  // ══════════════ MUST REACH GROQ — action required / pick a slot ══════════════
  {
    id: 'action-01', expect: true, group: 'action required',
    subject: 'Congratulations! You have been shortlisted',
    from: 'Talent Team <careers@acmecorp.com>',
    body: 'You have been shortlisted for the Software Engineer role. Please select your preferred interview slot by 30-07-2026. Book here: https://acmecorp.com/schedule/abc123',
  },
  {
    id: 'action-02', expect: true, group: 'action required',
    subject: 'Next step: schedule your interview',
    from: 'hr@startup.io',
    body: 'Please schedule your interview using the link below. https://calendly.com/acme/45min',
  },
  {
    id: 'action-03', expect: true, group: 'action required',
    subject: 'Book your slot for the technical round',
    from: 'recruiting@company.com',
    body: 'Book your slot before 1 August 2026. Slots are limited.',
  },
  {
    id: 'action-04', expect: true, group: 'action required',
    subject: 'Self-schedule your interview',
    from: 'talent@bigco.example',
    body: 'You may self-schedule your interview at a time that suits you. https://bigco.example/book/xyz',
  },
  {
    id: 'action-05', expect: true, group: 'action required',
    subject: 'Confirm your availability',
    from: 'people@scaleup.example',
    body: 'Please confirm your availability for the technical interview this week.',
  },
  {
    id: 'action-06', expect: true, group: 'action required',
    subject: 'Shortlisted for Data Analyst role',
    from: 'hr@analyticsfirm.example',
    body: 'You are shortlisted. Choose your slot from the available options by 29-07-2026.',
  },
  {
    id: 'action-07', expect: true, group: 'action required',
    subject: 'Pick a time for your screening call',
    from: 'recruiter@saasco.example',
    body: 'Please pick a time that works for you for your screening call. https://savvycal.com/saasco/screen',
  },
  {
    id: 'action-08', expect: true, group: 'action required',
    subject: 'Interview slot booking open',
    from: 'campus@placement.example',
    body: 'Slot booking for the technical interview is now open. Deadline: 30 July 2026.',
  },
  {
    id: 'action-09', expect: true, group: 'action required',
    subject: 'Share your availability for next week',
    from: 'jane.recruiter@midsize.example',
    body: 'Could you share your availability for an interview next week? We are flexible.',
  },
  {
    id: 'action-10', expect: true, group: 'action required',
    subject: 'Action needed: select your assessment slot',
    from: 'assessments@enterprise.example',
    body: 'Select your preferred slot for the coding assessment. Last date is 31-07-2026.',
  },

  // ══════════════ Boundary cases ══════════════
  {
    id: 'edge-01', expect: false, group: 'boundary',
    subject: 'Podcast interview with our CTO',
    from: 'newsletter@techmedia.example',
    body: 'Listen to our latest interview. New episodes weekly. Unsubscribe from newsletter.',
  },
  {
    id: 'edge-02', expect: false, group: 'boundary',
    subject: 'Rejected: Software Engineer application',
    from: 'noreply@company.example',
    body: 'Unfortunately we will not be moving forward with your application at this time.',
  },
  {
    id: 'edge-03', expect: true, group: 'boundary',
    subject: 'Re: Interview',
    from: 'hiring.manager@company.example',
    body: 'Thanks for confirming. See you on 29-07-2026 at 3:00 PM. https://meet.google.com/qqq-wwww-eee',
  },
  {
    id: 'edge-04', expect: false, group: 'boundary',
    subject: 'Your Google Meet recording is ready',
    from: 'drive-noreply@google.com',
    body: 'Your recording from the meeting is ready at https://meet.google.com/recordings/abc',
  },
  {
    id: 'edge-05', expect: false, group: 'boundary',
    subject: 'Placement drive announcement',
    from: 'tpo@college.edu',
    body: 'A placement drive will be announced soon. 25 companies are visiting. Details to follow.',
  },

  // ══════════════ Hardest adversarial cases ══════════════
  // Promotional mail wearing the exact clothes of a genuine invitation.
  {
    id: 'edge-06', expect: false, group: 'adversarial promo',
    subject: 'Your interview is scheduled — with 50 companies',
    from: 'campaign@megajobs.example',
    body: 'Your interview is scheduled with 50 companies at our virtual job fair on 30-07-2026 at 10:00 AM. Register now. Unsubscribe from job alerts.',
  },
  {
    id: 'edge-07', expect: false, group: 'adversarial promo',
    subject: 'Slot booking open — 200 openings',
    from: 'noreply@bulkhiring.example',
    body: 'Slot booking is open for 200 openings. Book your slot now. Recommended jobs for you. Unsubscribe.',
  },
  {
    id: 'edge-08', expect: false, group: 'adversarial promo',
    subject: 'Technical interview preparation course',
    from: 'sales@interviewprep.example',
    body: 'Ace your technical interview! Enroll in our course before 31-07-2026. Limited time discount. Buy now.',
  },
  {
    id: 'edge-09', expect: true, group: 'action required',
    subject: 'Assessment invite — choose your window',
    from: 'talent@fintechco.example',
    body: 'You have cleared the resume screening round. Please choose a time for your online assessment. https://fintechco.example/schedule/xyz',
  },
  {
    id: 'edge-10', expect: true, group: 'scheduled',
    subject: 'Meeting confirmed',
    from: 'hiring@quietstartup.example',
    body: 'Confirming our chat about the backend role on 3 August 2026 at 4:00 PM. https://meet.google.com/zzz-yyyy-xxx',
  },
];
