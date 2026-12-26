// The page works without this file. It adds the browser bar colour and the release version.
const barColour = document.querySelector('meta[name="theme-color"]');

function matchBar() {
  barColour.content = document.getElementById('pick-pdf').checked ? '#ffffff' : '#160d2a';
}
document.querySelector('.files').addEventListener('change', matchBar);
matchBar();

fetch('https://api.github.com/repos/Abudora-0/Jhalak/releases', {
  headers: { Accept: 'application/vnd.github+json' },
})
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`GitHub answered ${r.status}`))))
  .then((releases) => {
    // Android releases are tagged android-v*, so only Windows ones count here
    const latest = releases.find((r) => !r.draft && !r.prerelease && r.tag_name.startsWith('v'));
    if (!latest) return;
    const { tag_name, published_at } = latest;
    const date = new Date(published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const line = document.getElementById('version');
    line.textContent = `Latest version: ${tag_name.replace(/^v/, '')}, released ${date}`;
    line.hidden = false;
  })
  .catch(() => {}); // The download link does not depend on it
