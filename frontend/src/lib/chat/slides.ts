export interface Slide {
  title: string;
  points: string[];
  notes: string;
}

const SLIDE_HEADING = /^#{1,3}\s*(?:الشريحة|شريحة|slide)\s*[\d٠-٩]+\s*[:：\-—–]?\s*(.*)$/i;
const NOTES = /^(?:\*\*)?(?:ملاحظات المتحدث|speaker notes)(?:\*\*)?\s*[:：]\s*(.*)$/i;

/** Slides written by the model as «## الشريحة N: العنوان» blocks. Empty when the text is not a deck. */
export function parseSlides(text: string): Slide[] {
  const slides: Slide[] = [];
  let current: Slide | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = line.match(SLIDE_HEADING);
    if (heading) {
      current = { title: heading[1].replace(/\*\*/g, '').trim(), points: [], notes: '' };
      slides.push(current);
      continue;
    }
    if (!current || !line) continue;
    const notes = line.match(NOTES);
    if (notes) {
      current.notes = notes[1].trim();
    } else if (current.notes) {
      current.notes += ` ${line}`;
    } else {
      current.points.push(line.replace(/^([-*•]|\d+[.)])\s+/, ''));
    }
  }
  return slides.length >= 2 ? slides : [];
}
