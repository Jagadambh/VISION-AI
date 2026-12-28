import React from 'react';
import { ShieldAlert } from 'lucide-react';

export function SafetyNotice() {
  return (
    <footer className="safety-notice" role="note" aria-label="Safety information">
      <ShieldAlert size={20} className="safety-notice__icon" aria-hidden="true" />
      <p>
        <strong>Safety Notice:</strong> VisionMate provides assistive audio cues only. Left, center, and right
        describe horizontal <em>camera frame position</em> — not actual distance. VisionMate cannot guarantee
        obstacle avoidance and must <strong>not</strong> replace a white cane, guide dog, or mobility training.
      </p>
    </footer>
  );
}
