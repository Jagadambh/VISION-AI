/**
 * Announcement Manager
 * Prevents VisionMate from repeatedly announcing the same objects during continuous scanning.
 * Applies configurable cooldowns per (object label + horizontal position) pair.
 */

const NUMBER_WORDS = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
};

const VOWELS = ['a', 'e', 'i', 'o', 'u'];

const IRREGULAR_PLURALS = {
  person: 'people',
  knife: 'knives',
  toothbrush: 'toothbrushes',
  bench: 'benches',
  bus: 'buses',
  couch: 'couches',
  mouse: 'mice',
  scissors: 'pairs of scissors',
  'wine glass': 'wine glasses',
  'teddy bear': 'teddy bears',
};

function formatNoun(label, displayLabel, count) {
  const name = (displayLabel || label || 'object').toLowerCase();
  if (count === 1) {
    const article = VOWELS.includes(name[0]) ? 'an' : 'a';
    return `${article} ${name}`;
  }
  const plural =
    IRREGULAR_PLURALS[label?.toLowerCase()] ||
    (/(s|x|z|ch|sh)$/.test(name) ? `${name}es` : `${name}s`);
  return `${NUMBER_WORDS[count] || count} ${plural}`;
}

export class AnnouncementManager {
  constructor() {
    this.lastSpokenByKey = new Map();
    this.lastEmptyAnnouncement = 0;
  }

  reset() {
    this.lastSpokenByKey.clear();
    this.lastEmptyAnnouncement = 0;
  }

  /**
   * Returns a concise sentence for newly detected or cooled-down objects,
   * or null if everything visible is still within its cooldown window.
   */
  getAnnouncement(objects, cooldownSeconds = 6, maxItems = 3) {
    const now = Date.now();
    const cooldownMs = Math.max(1000, cooldownSeconds * 1000);

    // Prune stale keys periodically
    for (const [key, ts] of this.lastSpokenByKey.entries()) {
      if (now - ts > Math.max(cooldownMs * 3, 30000)) {
        this.lastSpokenByKey.delete(key);
      }
    }

    if (!objects || objects.length === 0) {
      if (now - this.lastEmptyAnnouncement > Math.max(cooldownMs * 2, 12000)) {
        this.lastEmptyAnnouncement = now;
        return null; // Keep continuous scanning quiet when nothing is detected
      }
      return null;
    }

    // Group visible objects by label + position
    const groups = new Map();
    for (const obj of objects) {
      const key = `${obj.label}:${obj.position}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          label: obj.label,
          displayLabel: obj.display_label || obj.label,
          position: obj.position,
          positionPhrase: obj.position_phrase || 'in front of you',
          count: 0,
          maxArea: 0,
          maxConf: 0,
        });
      }
      const g = groups.get(key);
      g.count += 1;
      g.maxArea = Math.max(g.maxArea, obj.area_ratio || 0);
      g.maxConf = Math.max(g.maxConf, obj.confidence || 0);
    }

    const candidates = Array.from(groups.values())
      .filter((g) => {
        const lastTs = this.lastSpokenByKey.get(g.key) || 0;
        return now - lastTs >= cooldownMs;
      })
      .sort((a, b) => {
        const posScoreA = a.position === 'center' ? 0 : 1;
        const posScoreB = b.position === 'center' ? 0 : 1;
        if (posScoreA !== posScoreB) return posScoreA - posScoreB;
        if (b.maxArea !== a.maxArea) return b.maxArea - a.maxArea;
        return b.maxConf - a.maxConf;
      })
      .slice(0, maxItems);

    if (candidates.length === 0) {
      return null;
    }

    const sentences = candidates.map((g) => {
      this.lastSpokenByKey.set(g.key, now);
      const noun = formatNoun(g.label, g.displayLabel, g.count);
      const verb = g.count === 1 ? 'is' : 'are';
      const sentence = `${noun} ${verb} ${g.positionPhrase}.`;
      return sentence.charAt(0).toUpperCase() + sentence.slice(1);
    });

    return sentences.join(' ');
  }
}
