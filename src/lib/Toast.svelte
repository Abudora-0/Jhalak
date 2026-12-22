<script lang="ts">
  let text = $state('');
  let bad = $state(false);
  let timer = 0;

  export function show(message: string, error = false) {
    text = message;
    bad = error;
    clearTimeout(timer);
    timer = window.setTimeout(() => (text = ''), error ? 6000 : 3000);
  }
</script>

<div class="wrap" role="status" aria-live="polite">
  {#if text}<span class={{ bad }}>{text}</span>{/if}
</div>

<style>
  .wrap { position: fixed; inset: auto 0 128px; display: grid; justify-items: center; pointer-events: none; z-index: 20; }
  span { max-width: 80vw; padding: 10px 18px; border-radius: 14px; background: #1b0f31; color: #fff; border: 1px solid rgba(255, 255, 255, 0.14); overflow-wrap: anywhere; }
  .bad { background: #7d1f3c; }
</style>
