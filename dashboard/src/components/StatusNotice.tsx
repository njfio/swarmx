interface StatusNoticeProps {
  tone: 'success' | 'error';
  message: string;
  className?: string;
  size?: 'xs' | 'sm';
}

const TONE_CLASSES: Record<StatusNoticeProps['tone'], string> = {
  success: 'border-emerald-800/40 bg-emerald-950/40 text-emerald-300',
  error: 'border-red-800/40 bg-red-950/40 text-red-300',
};

const SIZE_CLASSES: Record<NonNullable<StatusNoticeProps['size']>, string> = {
  xs: 'px-3 py-2 text-xs',
  sm: 'px-3 py-2 text-sm',
};

export function StatusNotice({
  tone,
  message,
  className = '',
  size = 'xs',
}: StatusNoticeProps) {
  const classes = ['rounded border', TONE_CLASSES[tone], SIZE_CLASSES[size], className]
    .filter(Boolean)
    .join(' ');

  return <div className={classes}>{message}</div>;
}
