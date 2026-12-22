import { cva } from 'class-variance-authority';

// The frame every field shares: Input, MoneyInput, Select, Combobox (and later DateInput).
// It draws the border and the surface and shows the state of the control inside it – the focus
// ring sits on the frame (`focus-within`), the native control inside suppresses its own.
// Measures: components/Input/styles.css – height 36 (sm 32), padding 10 (sm 8), hairline border
// `line-field`, radius 4, surface `surface-field`, text-body.
//
// `has-[[data-force~=…]]` lets the gallery show a state statically on the control inside
// (ui/states.css); real use never sets it.
export const fieldFrame = cva(
  [
    'flex w-full min-w-0 items-center gap-2 border-hairline rounded-control',
    'h-control px-2.5 text-body bg-surface-field text-default cursor-text',
    'border-line-field transition-colors duration-hover ease-move',
    'hover:border-text-muted has-[[data-force~=hover]]:border-text-muted',
  ],
  {
    variants: {
      // `field`: the focus ring follows the control inside. `trigger`: the frame is the control
      // itself (a button: Select, date picker) and is open while its popup is.
      kind: {
        field: [
          'focus-within:border-accent focus-within:focus-ring',
          'has-[[data-force~=focus]]:border-accent has-[[data-force~=focus]]:focus-ring',
        ],
        trigger: [
          'cursor-pointer text-start justify-between',
          'focus-visible:border-accent focus-visible:focus-ring data-[force~=focus]:border-accent data-[state=open]:border-accent',
        ],
      },
      size: { md: '', sm: 'h-control-sm px-2' },
      state: {
        default: '',
        // Error and warning keep their colour in hover and focus, too.
        error:
          'border-status-critical hover:border-status-critical focus-within:border-status-critical has-[[data-force~=hover]]:border-status-critical has-[[data-force~=focus]]:border-status-critical',
        warning:
          'border-status-warning hover:border-status-warning focus-within:border-status-warning has-[[data-force~=hover]]:border-status-warning has-[[data-force~=focus]]:border-status-warning',
        // Finalised: readable like text, without field surface, with a lock in front.
        readonly:
          'border-line bg-transparent cursor-default hover:border-line has-[[data-force~=hover]]:border-line',
        disabled:
          'border-line bg-surface-disabled text-disabled cursor-not-allowed hover:border-line has-[[data-force~=hover]]:border-line',
      },
    },
    defaultVariants: { size: 'md', state: 'default', kind: 'field' },
  },
);

/** The native control inside a frame: borderless, takes the frame's width, no own focus ring. */
export const fieldControl =
  'm-0 h-full min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-inherit outline-none placeholder:text-hint disabled:placeholder:text-disabled';

/** Icon at the start of a field (muted). */
export const fieldIcon = 'text-muted';

/** Addon at the end of a field: unit or shortcut. */
export const fieldAddon = 'inline-flex flex-none items-center gap-1 whitespace-nowrap text-hint';
