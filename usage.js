// Google Analytics runs only after a yes. Until then the gtag lines in each page queue in memory and nothing
// leaves the device. `vb-usage` holds the answer: 'yes', 'no', or absent while nobody has answered.
(() => {
    const KEY = 'vb-usage', ID = 'G-RBPL9H3D0Y', host = location.hostname;
    const PRIVACY = new URL('privacy.html', document.currentScript.src).href; // beside this file, also from guides/
    // The same computers as ANALYTICS_DISABLED in app.js, plus the brackets browsers put around ::1.
    const LOCAL = location.protocol === 'file:' || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)
        || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);
    const switches = [...document.querySelectorAll('input[data-usage]')];
    let answer, bar, script, ran = false;

    function stored() {
        try {
            const value = localStorage.getItem(KEY);
            return value === 'yes' || value === 'no' ? value : null;
        } catch (_) { return null; }
    }

    function save(next) {
        try { localStorage.setItem(KEY, next); } catch (_) {} // it still holds for this page
        follow(next);
    }

    function follow(next) {
        if (next === answer) return;
        // What happened during a no is never sent. Kept are the page's own `js` and `config`, and app.js's last `set`,
        // which names the screen: without it Google reads document.title, which can hold the team names.
        if (answer === 'no' && !ran) {
            const queue = window.dataLayer;
            queue.push(...queue.splice(2).filter(entry => entry[0] === 'set').slice(-1));
        }
        answer = next;
        window['ga-disable-' + ID] = next !== 'yes';
        switches.forEach(box => { box.checked = next === 'yes'; });
        if (bar) bar.remove();
        bar = null;
        document.documentElement.style.removeProperty('--usage-h'); // the observer sleeps in a tab in the background
        if (next === 'yes') { load(); return; }
        forget();
        if (!next) ask();
    }

    function load() {
        if (LOCAL || script) return;
        script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
        script.onload = () => { ran = true; };
        script.onerror = () => { script = null; }; // offline or blocked: off and on tries again
        document.head.append(script);
    }

    // The cookies hold the ID. Without an answer they date from before the app asked, and a later yes must not
    // join those visits up. Any other `_ga_…` belongs to another site on this host.
    function forget() {
        ['_ga', ID.replace('G-', '_ga_')].forEach(name => ['', '; domain=' + host].forEach(domain => {
            document.cookie = `${name}=; path=/; max-age=0${domain}`;
        }));
    }

    function ask() {
        bar = document.createElement('div');
        bar.className = 'usage-ask';
        bar.setAttribute('role', 'region');
        bar.setAttribute('aria-label', 'Usage statistics');
        bar.innerHTML = `
            <p><strong>May SpikeSheet count how it is used?</strong> Google Analytics would see things like the screens
                you open and set scores, never team names or jersey numbers. <a href="${PRIVACY}">What is counted</a></p>
            <div>
                <button type="button" class="btn btn-secondary btn-sm" value="no">No thanks</button>
                <button type="button" class="btn btn-secondary btn-sm" value="yes">Yes, that's OK</button>
            </div>`;
        bar.querySelectorAll('button').forEach(b => b.addEventListener('click', () => save(b.value)));
        document.body.append(bar);
        // For one load after a release this script can meet the previous stylesheet, which does not know the bar.
        if (getComputedStyle(bar).position !== 'fixed') { bar.remove(); return; }
        // Room for the bar at the end of the page. Hidden or removed, its height is 0.
        new ResizeObserver(([{ target }]) => {
            document.documentElement.style.setProperty('--usage-h', target.offsetHeight + 'px');
        }).observe(bar, { box: 'border-box' });
    }

    switches.forEach(box => {
        [box, document.querySelector(`label[for="${box.id}"]`)].forEach(el => el.classList.remove('hidden'));
        box.addEventListener('change', () => save(box.checked ? 'yes' : 'no'));
    });
    follow(stored());
    // The answer can change in another tab, or on the page that Back returns from.
    addEventListener('storage', e => { if (!e.key || e.key === KEY) follow(stored()); }); // no key: all storage was cleared
    addEventListener('pageshow', e => { if (e.persisted) follow(stored()); });
})();
