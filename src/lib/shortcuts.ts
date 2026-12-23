import type { Kind } from './file';

/** Keys that are pressed together are joined with "+". Separate keys are separate entries. */
export type Shortcut = [keys: string[], what: string];

export const everywhere: Shortcut[] = [
  [['Ctrl+O'], 'Open a file'],
  [['Ctrl+E'], 'Show the file in Explorer'],
  [['F1'], 'This list'],
];

export const shortcuts: Record<Kind, Shortcut[]> = {
  video: [
    [['Space'], 'Play or pause'],
    [['Left', 'Right'], 'Back or forward 5 seconds'],
    [['J', 'L'], 'Back or forward 10 seconds'],
    [[',', '.'], 'One frame back or forward'],
    [['0 to 9'], 'Jump to a tenth of the video'],
    [['[', ']'], 'Slower or faster'],
    [['Backspace'], 'Normal speed'],
    [['R'], 'Repeat a part: start, end, off'],
    [['Up', 'Down'], 'Volume'],
    [['M'], 'Mute'],
    [['C'], 'Next subtitles'],
    [['G', 'H'], 'Subtitles earlier or later'],
    [['A'], 'Next audio track'],
    [['B', 'N'], 'Previous or next video'],
    [['P'], 'Playlist'],
    [['S'], 'Screenshot'],
    [['I'], 'Mini player'],
    [['F'], 'Full screen'],
  ],
  image: [
    [['Left', 'Right'], 'Previous or next image'],
    [['+', '-'], 'Zoom in or out'],
    [['0'], 'Fit to the window'],
    [['1'], 'Actual size'],
    [['R'], 'Rotate'],
    [['F'], 'Flip'],
    [['E'], 'Edit'],
    [['Ctrl+Z', 'Ctrl+Y'], 'Undo or redo an edit'],
    [['I'], 'Details'],
    [['F5'], 'Slideshow'],
    [['F11'], 'Full screen'],
    [['Ctrl+C'], 'Copy the picture'],
    [['Ctrl+P'], 'Print'],
    [['Delete'], 'Move to the Recycle Bin'],
  ],
  pdf: [
    [['Ctrl+F'], 'Search'],
    [['Ctrl+G'], 'Go to a page'],
    [['PageUp', 'PageDown'], 'Previous or next page'],
    [['Space'], 'Scroll down'],
    [['Ctrl++', 'Ctrl+-'], 'Zoom in or out'],
    [['Ctrl+0'], '100%'],
    [['W'], 'Fit the width, then the page'],
    [['F11'], 'Full screen'],
    [['D'], 'Dark pages'],
    [['Ctrl+S'], 'Save'],
    [['Ctrl+Shift+S'], 'Save pages as a new PDF'],
    [['Ctrl+P'], 'Print'],
    [['Ctrl+Z', 'Ctrl+Y'], 'Undo or redo'],
    [['Delete'], 'Remove the selected mark'],
    [['Alt+Up', 'Alt+Down'], 'Move the focused page'],
    [['Ctrl+PageUp', 'Ctrl+PageDown'], 'Previous or next PDF'],
    [['Esc'], 'Put the tool away'],
  ],
};
