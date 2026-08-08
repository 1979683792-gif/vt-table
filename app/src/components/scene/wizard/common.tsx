/**
 * 开局向导共享 UI 组件。
 */
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from './utils';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        void copyText(text).then((ok) => {
          if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          }
        });
      }}
      className="glass-panel-accent flex items-center gap-1.5 px-3 py-1.5 text-xs text-vt-accent transition-colors hover:bg-vt-accent-soft"
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? '已复制' : label}
    </button>
  );
}

export function StepNav({
  onBack,
  onNext,
  nextLabel = '下一步',
  nextDisabled = false,
}: {
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
}) {
  return (
    <div className="mt-6 flex items-center justify-between">
      {onBack ? (
        <button onClick={onBack} className="glass-panel px-4 py-2 text-sm text-vt-dim transition-colors hover:text-vt">
          上一步
        </button>
      ) : (
        <span />
      )}
      <button
        onClick={onNext}
        disabled={nextDisabled}
        className="glass-panel-accent px-5 py-2 text-sm text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
      >
        {nextLabel}
      </button>
    </div>
  );
}
