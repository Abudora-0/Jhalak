// Finding words in what a view shows

export interface Finder {
  /** How many matches there are. */
  find(query: string): number | Promise<number>;
  show(index: number): void | Promise<void>;
  clear(): void;
}

// Positions must not shift, so a letter that grows when lowered is left as it is
const lower = (text: string) => (text.toLowerCase().length === text.length ? text.toLowerCase() : text);

/** Every place [query] is written below [root], also across several pieces of text. */
export function matches(root: Node, query: string): Range[] {
  const nodes: Text[] = [];
  const starts: number[] = [];
  let all = '';
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode as Text;
    if (node.parentElement?.closest('style, script')) continue;
    nodes.push(node);
    starts.push(all.length);
    all += lower(node.data);
  }

  const at = (position: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const half = (low + high + 1) >> 1;
      if (starts[half] <= position) low = half;
      else high = half - 1;
    }
    return [nodes[low], position - starts[low]] as const;
  };

  const word = lower(query);
  const found: Range[] = [];
  for (let from = all.indexOf(word); word && from >= 0; from = all.indexOf(word, from + word.length)) {
    const range = document.createRange();
    range.setStart(...at(from));
    const [node, offset] = at(from + word.length - 1);
    range.setEnd(node, offset + 1);
    found.push(range);
  }
  return found;
}

/** Marks the matches, the current one stronger. Older WebViews only get the current one, as a selection. */
export function paint(all: Range[], now?: Range) {
  if ('highlights' in CSS) {
    CSS.highlights.set('found', new Highlight(...all));
    CSS.highlights.set('found-now', new Highlight(...(now ? [now] : [])));
  } else {
    const selection = getSelection()!;
    selection.removeAllRanges();
    if (now) selection.addRange(now);
  }
}

export const reveal = (range: Range) => range.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });

/** For views whose whole text is on the page. */
export function textFinder(root: () => Node | undefined): Finder {
  let found: Range[] = [];
  return {
    find(query) {
      const from = root();
      found = from ? matches(from, query) : [];
      paint(found);
      return found.length;
    },
    show(index) {
      paint(found, found[index]);
      reveal(found[index]);
    },
    clear() {
      found = [];
      paint([]);
    },
  };
}
