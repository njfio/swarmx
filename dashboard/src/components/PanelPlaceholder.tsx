interface PanelPlaceholderProps {
  message: string;
  className?: string;
  size?: 'xs' | 'sm';
  centered?: boolean;
  animated?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<PanelPlaceholderProps['size']>, string> = {
  xs: 'text-xs',
  sm: 'text-sm',
};

export function PanelPlaceholder({
  message,
  className = '',
  size = 'sm',
  centered = false,
  animated = false,
}: PanelPlaceholderProps) {
  const classes = [
    SIZE_CLASSES[size],
    'text-zinc-500',
    centered ? 'flex items-center justify-center' : '',
    animated ? 'animate-pulse' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classes}>{message}</div>;
}
