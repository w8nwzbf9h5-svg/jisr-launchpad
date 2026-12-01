// Tester feedback shown on the home page, under "What testers told us".
//
// A message is added here by hand, and only when both are true:
//   - its sender ticked "You may show this message on the site" in the contact form
//     (the email that arrives then says  show_on_site: yes);
//   - it was read and found worth showing. The owner's rule (1 December 2026): show what is about the
//     project, whether praise or criticism; never spam, tests of the form, or talk about anything else.
//
// Rules for an entry:
//   - the sender's own words. They may be shortened, never reworded, and never invented;
//   - no email address, no link, and nothing that promises a price or a profit;
//   - criticism is shown like praise;
//   - written in another language: show it in English and set translated: true.
//
//   date        the day it was sent, as YYYY-MM-DD
//   topic       "Bug or problem", "Question", "Idea or feedback" or "Partnership" (the form's own choices)
//   text        the message
//   name        the name the sender asked to show, or "" for none
//   translated  true when text is our English translation of the message
//   status      "", "Fixed", "Planned" or "Answered"
//   reply       our answer, or "" for none. English.
//
// Newest first. Example:
//   { date: "2026-12-01", topic: "Bug or problem", text: "The chart took a long time to open.", name: "Sam", translated: false, status: "Fixed", reply: "It opens in a few seconds now." },
window.JISR_FEEDBACK = [
];
