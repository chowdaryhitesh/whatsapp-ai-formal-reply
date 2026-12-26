'use strict';

const PROJECT_UPDATE_CONVERSATION = [
  { role: 'incoming', text: 'Hi, good morning! Hope your week is going well.' },
  { role: 'outgoing', text: 'Good morning! Going well, thank you. How are things on your end?' },
  { role: 'incoming', text: 'Can you send me the project update?' },
];

const APOLOGY_CONVERSATION = [
  { role: 'incoming', text: 'We were expecting the revised proposal before 2 PM today.' },
  { role: 'incoming', text: 'Could you please confirm when we will receive it?' },
];

const FOLLOWUP_CONVERSATION = [
  { role: 'outgoing', text: 'I shared the finalized invoice for Q3 last Monday.' },
  { role: 'incoming', text: 'Thanks, I have forwarded it to finance.' },
];

const LONG_CONVERSATION_30 = Array.from({ length: 30 }, (_, idx) => ({
  role: idx % 2 === 0 ? 'incoming' : 'outgoing',
  text: `Message number ${idx + 1}: Discussing milestone ${idx + 1} timeline.`,
}));

const MOCK_STYLE_REPLIES = {
  highly_formal: 'Certainly. I shall provide the latest project update to you shortly.',
  professional: 'Certainly. I will share the latest project update with you shortly.',
  polite_respectful: 'Thank you for checking in. I would be happy to share the latest project update with you shortly.',
  short_direct: 'Certainly, I will send the project update shortly.',
  friendly_professional: 'Of course! I will send over the latest project update shortly.',
  apologetic: 'I sincerely apologize for the delay. I will share the revised update with you as soon as possible.',
  request_followup: 'I hope you are well. Could you please share an update on the status when you have a moment?',
};

module.exports = {
  PROJECT_UPDATE_CONVERSATION,
  APOLOGY_CONVERSATION,
  FOLLOWUP_CONVERSATION,
  LONG_CONVERSATION_30,
  MOCK_STYLE_REPLIES,
};
