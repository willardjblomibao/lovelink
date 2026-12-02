import { format } from 'date-fns';

/**
 * One question a day, the same for both partners: picked from the local date,
 * like the daily quote. Add freely to the end; reordering changes past days.
 */
export const DAILY_QUESTIONS = [
  "What's your favourite memory of us so far?",
  'What made you smile today?',
  "If we could teleport anywhere for a date tonight, where would we go?",
  "What's one small thing I do that makes you feel loved?",
  'Which song reminds you of us?',
  'What was your very first impression of me?',
  "What's something new you'd like us to try together?",
  'What would your perfect lazy Sunday with me look like?',
  "What's a dream you haven't told me about yet?",
  'Which moment did you know you really liked me?',
  "What's your favourite photo of us, and why?",
  "What's one thing you're proud of me for?",
  'If we wrote a movie about us, what would it be called?',
  "What's a food you'd love us to cook together?",
  'Where do you see us one year from now?',
  "What's the funniest thing that's happened to us?",
  "What's one habit of mine you secretly find cute?",
  'What would you put in a time capsule for us?',
  "What's something you'd like more of in our relationship?",
  "What's the best gift you've ever received, from anyone?",
  'Which three words describe us as a couple?',
  "What's a place you want to show me someday?",
  "What's your love language, in your own words?",
  'What did you dream about recently?',
  "What's a tiny goal you have for this week?",
  'If we had a couple theme song, what would it be?',
  "What's something that always cheers you up when you're down?",
  'What date would you plan if money were no object?',
  "What's one thing you've learned from me?",
  'Which season feels most like us, and why?',
  "What's your favourite way to spend time with me when we're apart?",
  'What made you laugh the hardest this month?',
  "What's a compliment you've never told me?",
  'If we adopted a pet, what would we name it?',
  "What's one tradition you'd love for us to start?",
  "What's the most spontaneous thing you'd do with me?",
  'What do you miss most when we are apart?',
  "What's a movie or show we should watch together next?",
  'Which of our dates would you relive tomorrow?',
  "What's something about the future that excites you?",
  'How would you describe me to a stranger?',
  "What's a small win you had today?",
  'What would our dream home have in it?',
  "What's one fear you'd like my help with?",
  'What does a perfect birthday look like for you?',
  "What's one thing on your bucket list I don't know about?",
  'Which outfit of mine is your favourite?',
  "What's a sweet thing someone did for you as a kid?",
  'If today had a colour, what colour would it be?',
  "What's something you want to thank me for?"
] as const;

export function todayKey(d = new Date()): string {
  return format(d, 'yyyy-MM-dd');
}

export function questionForDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  return DAILY_QUESTIONS[dayNumber % DAILY_QUESTIONS.length];
}
