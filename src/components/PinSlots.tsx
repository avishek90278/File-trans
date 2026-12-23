import { useRef } from 'react';

interface PinDigitsProps {
  pin: string | null;
  onClick?: () => void;
}

export function PinDigits({ pin, onClick }: PinDigitsProps) {
  const chars = (pin || '     ').slice(0, 5).split('');
  return (
    <button
      type="button"
      className="pin-digits-grid"
      onClick={onClick}
      title={pin ? 'Click to copy 5-digit PIN' : 'Generating PIN'}
      disabled={!pin}
    >
      {chars.map((ch, idx) => (
        <span key={idx} className={`pin-digit-tile mono tabular ${ch.trim() ? 'filled' : ''}`}>
          {ch.trim() || '•'}
        </span>
      ))}
    </button>
  );
}

interface PinOtpInputProps {
  value: string;
  onChange: (pin: string) => void;
  onComplete?: (pin: string) => void;
}

export function PinOtpInput({ value, onChange, onComplete }: PinOtpInputProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 5 }, (_, i) => value[i] || '');

  const handleDigit = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = digits.slice();
      next[idx] = '';
      onChange(next.join('').replace(/\s/g, ''));
      return;
    }

    if (clean.length > 1) {
      const merged = clean.slice(0, 5);
      onChange(merged);
      refs.current[Math.min(4, merged.length - 1)]?.focus();
      if (merged.length === 5) onComplete?.(merged);
      return;
    }

    const next = digits.slice();
    next[idx] = clean;
    const joined = next.join('');
    onChange(joined);
    if (idx < 4) {
      refs.current[idx + 1]?.focus();
    } else if (joined.length === 5) {
      onComplete?.(joined);
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 4) {
      refs.current[idx + 1]?.focus();
    } else if (e.key === 'Enter' && value.length === 5) {
      onComplete?.(value);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    const pinMatch = text.match(/pin=(\d{5})/i) || text.match(/\b(\d{5})\b/);
    if (pinMatch) {
      e.preventDefault();
      onChange(pinMatch[1]);
      refs.current[4]?.focus();
      onComplete?.(pinMatch[1]);
    }
  };

  return (
    <div className="otp-grid" role="group" aria-label="5-digit sender PIN">
      {digits.map((d, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={5}
          value={d}
          aria-label={`PIN digit ${idx + 1}`}
          className={`otp-slot mono tabular ${d ? 'filled' : ''}`}
          onChange={(e) => handleDigit(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
        />
      ))}
    </div>
  );
}
