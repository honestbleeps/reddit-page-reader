# Reddit page reader

Finds people, posts, comments and votes on Reddit pages, on both the old and the new layout. Browser extensions copy it in, so that a change on Reddit needs to be fixed only once.

It only reads the page and, on feeds that leave it out, adds the author's name to a post. It has no dependencies, makes no requests, stores nothing and uses no extension APIs.

## Files

- `src/page.js` finds elements, also inside open shadow roots. It sets `globalThis.userTaggerPage`.
- `src/reddit.js` has everything specific to Reddit. It sets `globalThis.userTaggerSite`.

They are plain scripts, not modules, so an extension can list them in its manifest without a build step. A bundler can import them for their side effects.

## Use

```js
const { closestAcross, collector } = globalThis.userTaggerPage;
const DONE = 'data-my-extension'; // marks links that were handled, and your own elements
const collect = collector({ skip: DONE, onRoot: root => { /* observe this shadow root too */ } });
const site = globalThis.userTaggerSite({ DONE, closestAcross, collect });

site.beforeScan();
for (const { a, username, id, mention } of site.findAccounts()) {
	a.setAttribute(DONE, '1');
	site.iconSpot(a).after.after(myIcon(username));
}
```

| Function | What it gives |
|---|---|
| `findAccounts()` | Links that show a person's name and aren't marked with `DONE`. `id` is null if the page doesn't say it reliably. `mention` is true for names written in a text. |
| `beforeScan()` | Adds the author's name to feed posts that leave it out. Call it before `findAccounts()`. |
| `iconSpot(link)` | The element to put an icon after, and whether its position needs a check. |
| `stillThere(link)` | False once the page says a link belongs to a different account than before. |
| `sourceOf(link)` | The address of the post or comment a name is on. |
| `voteOn(event)` | For a click on a vote button: whose post or comment it is, and `read()` for its current vote. |
| `signedInAs()` | The username of the viewer, or null. |
| `layout()` | `"old"`, `"new"` or null. |
| `health(found)` | How many posts and comments had an author that could be found, to notice when Reddit changes. |

## Copying it into an extension

Copy the files of one tagged version unchanged, together with `LICENSE`, and write down which version it is. Make fixes here, then copy the new version.

## Tests

`npm ci --ignore-scripts && npm test`

Test pages must be made up. Never commit a saved Reddit page: it has real people's names and posts, and can have the viewer's account.
