<script lang="ts">
  import type { OpenPdf } from './engine';
  import type { PageRef } from './marks';

  let { page, doc }: { page: PageRef; doc: OpenPdf } = $props();
  let host: HTMLElement;

  $effect(() => {
    const { index, turn } = page;
    let stop = () => {};
    let gone = false;
    doc.proxy.getPage(index + 1).then(async (p) => {
      if (gone) return;
      const rotation = (p.rotate + turn) % 360;
      const base = p.getViewport({ scale: 1, rotation });
      const fit = Math.min(90 / base.width, 122 / base.height);
      const viewport = p.getViewport({ scale: fit * devicePixelRatio, rotation });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.cssText = `width:${base.width * fit}px;height:${base.height * fit}px;display:block;background:#fff`;
      const task = p.render({ canvas, viewport });
      stop = () => task.cancel();
      await task.promise;
      host.replaceChildren(canvas);
    }).catch(() => {});
    return () => { gone = true; stop(); };
  });
</script>

<span bind:this={host}></span>
