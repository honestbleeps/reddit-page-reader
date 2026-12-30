// The Reddit part of the content script (www, old and sh). One scanner serves every Reddit interface, because
// www.reddit.com can show either layout depending on the account's setting.
//
//   old layout:  <div class="thing" data-author="x" data-author-fullname="t2_.."> ... <a class="author" href=".../user/x">
//   new layout:  <shreddit-post|shreddit-comment author="x" author-id="t2_.."> ... <a href="/user/x/">
//
// Rather than depend on either layout's classes, we look for links to /user/<name>, and use a
// stable id only when the enclosing post/comment carries one AND names the same author.
// A new-layout comment doesn't carry it itself, but elements inside it do: see commentIds().
globalThis.userTaggerSite = ({ DONE, closestAcross, collect }) => {
  const USER_HREF = /^(?:https?:\/\/(?:www|old|sh|new)\.reddit\.com)?\/(?:user|u)\/([A-Za-z0-9_-]{3,20})\/?(?:[?#].*)?$/;

  const NAME = /^[A-Za-z0-9_-]{3,20}$/;

  // "t2_abc" (some pages) and "abc" (others) must be the same account.
  const normId = (id) => String(id).replace(/^t2_/i, "").toLowerCase();

  // ---- ids of people who wrote new-layout comments -------------------------------------
  // <shreddit-comment> has the author's name but not their id. Two elements inside it do (seen on real pages, Dec 2026):
  //   <shreddit-overflow-menu>, the "..." menu, with the name beside the id. On a long thread most of these aren't there yet.
  //   <author-flair-event-handler>, without a name. Signed in, every comment had one, also when the author has no flair. Signed out, hardly any.
  // Beware of <shreddit-comment-action-row>: it has the author's name beside the VIEWER's id.
  // An id is used only if a menu it's from names the comment's own author, it isn't the viewer's (unless the viewer wrote the
  // comment), and nothing else on the page contradicts it: one id with two names, or one name with two ids. If a comment's
  // two elements disagree, the nameless one isn't believed anywhere on the page.
  const authorOf = (comment) => (comment.getAttribute("author") || "").toLowerCase();
  let read = null; // of the page as it is right now: kept only until the current scan is over
  function commentIds() {
    if (read) return read;
    const names = new Map(), ids = new Map(), byComment = new Map(), nameless = new Map();
    const add = (map, k, v) => map.set(k, (map.get(k) || new Set()).add(v));
    for (const el of document.querySelectorAll("shreddit-overflow-menu[author-id][author-name],shreddit-post[author-id][author]")) {
      const menu = el.localName !== "shreddit-post", name = el.getAttribute(menu ? "author-name" : "author").toLowerCase(), id = normId(el.getAttribute("author-id"));
      if (!/^[a-z0-9]+$/.test(id) || !NAME.test(name)) continue;
      add(names, id, name); add(ids, name, id);
      const comment = menu && el.closest("shreddit-comment"); // the nearest one, so a reply's menu is never its parent's
      if (comment && authorOf(comment) === name) byComment.set(comment, id);
    }
    for (const el of document.querySelectorAll("shreddit-comment author-flair-event-handler[userid]")) {
      const comment = el.closest("shreddit-comment"), id = normId(el.getAttribute("userid"));
      if (/^[a-z0-9]+$/.test(id) && NAME.test(authorOf(comment))) nameless.set(comment, id);
    }
    if (![...nameless].some(([c, id]) => byComment.has(c) && byComment.get(c) !== id)) {
      for (const [c, id] of nameless) { add(names, id, authorOf(c)); add(ids, authorOf(c), id); byComment.set(c, id); }
    }
    const app = document.querySelector("shreddit-app"), me = normId(app?.getAttribute("logged-in-user-id") || ""), myName = (app?.getAttribute("logged-in-username") || "").toLowerCase();
    const wrong = (id, name) => names.get(id)?.size > 1 || ids.get(name)?.size > 1 || (id === me && name !== myName);
    read = { of: (comment, name) => { const id = byComment.get(comment); return id && !wrong(id, name) ? id : null; }, wrong };
    queueMicrotask(() => { read = null; });
    return read;
  }

  // ---- finding accounts -----------------------------------------------------------
  // Only trust an id when the holder's author is the same person as the link. Otherwise a
  // mention like /u/other inside someone's comment would inherit the commenter's id.
  function stableId(link, username) {
    const holder = closestAcross(link, "[author-id],[data-author-fullname]");
    if (holder) {
      const author = (holder.getAttribute("author") || holder.getAttribute("data-author") || "").toLowerCase();
      if (author === username.toLowerCase()) {
        const raw = holder.getAttribute("author-id") || holder.getAttribute("data-author-fullname");
        if (raw) return normId(raw);
      }
    }
    // Old layout (seen on real comment pages): the author link itself carries its id as a class,
    // e.g. <a class="author may-blank id-t2_abc12">. It sits on the link, so it can't be borrowed
    // from a neighbour; body mentions never have the "author" class.
    if (link.classList && link.classList.contains("author")) {
      for (const c of link.classList) {
        const m = /^id-t2_([a-z0-9]+)$/i.exec(c);
        if (m) return normId(m[1]);
      }
    }
    const comment = closestAcross(link, "shreddit-comment"), name = username.toLowerCase();
    return comment && authorOf(comment) === name ? commentIds().of(comment, name) : null;
  }

  // The id can arrive after the name. Then the link is scanned again, so its icon goes by the id from then on. The same if
  // the page later contradicts an id. An id that only went away changes nothing.
  const given = new WeakMap(); // link in a new-layout comment -> who it was taken for
  function stillThere(link) {
    const was = given.get(link);
    if (!was) return true;
    const now = stableId(link, was.username);
    return now === was.id || (!now && !commentIds().wrong(was.id, was.username.toLowerCase()));
  }

  // Icons belong in the page's main content only, not in its top bar, menus, sidebar or footer. This names the
  // parts to skip rather than the part to keep, so a layout we don't recognise shows an extra icon, not none.
  // Old layout: #header, .side, .footer-parent. New layout: landmark elements and the account menu.
  const CHROME = `#header,.side,.footer-parent,#user-drawer-content,header,nav,aside,footer,
    [role="banner"],[role="navigation"],[role="complementary"],[role="contentinfo"]`;
  const POST = "shreddit-post,shreddit-comment,.thing";
  function outsideContent(link) {
    const part = closestAcross(link, CHROME);
    return !!part && !closestAcross(part, POST); // a <header> inside a post is still part of the post
  }

  // A name written in the text of a post or comment, as opposed to whoever posted it.
  // Both layouts put text in .md (seen on real pages, Dec 2026). A new-layout comment also says who wrote it, so any other name
  // in it is a mention. The new layout has text outside posts and comments too, in a <p>, which never holds an author there.
  // (On the old layout it does: p.tagline.)
  const TEXT = '.md,[slot="text-body"]';
  function isMention(link, username) {
    const at = closestAcross(link, `${TEXT},${POST}`);
    if (link.closest("p") && document.querySelector("shreddit-app")) return true;
    if (!at) return false;
    if (!at.matches(POST)) return true;
    return at.localName === "shreddit-comment" && at.hasAttribute("author") && at.getAttribute("author").toLowerCase() !== username.toLowerCase();
  }

  function findAccounts() {
    const out = [];
    for (const a of collect('a[href*="/user/"], a[href*="/u/"]')) {
      if (a.hasAttribute(DONE)) continue;
      const m = USER_HREF.exec(a.getAttribute("href") || "");
      if (!m) continue;
      const username = m[1];
      // Only the link that displays the person's name gets an icon: skips "Ad" labels, avatar-only
      // links and the like (seen on sh.reddit.com, where each ad links its advertiser twice).
      const label = (a.textContent || "").trim().replace(/^\/?u\//i, "");
      if (label.toLowerCase() !== username.toLowerCase()) continue;
      // Advertiser accounts are not people you'd tag.
      if (closestAcross(a, "shreddit-ad-post,.promotedlink")) continue;
      if (outsideContent(a)) continue;
      const id = stableId(a, username);
      if (closestAcross(a, "shreddit-comment")) given.set(a, { username, id });
      out.push({ a, username, id, mention: isMention(a, username) });
    }
    return out;
  }

  // ---- icon placement ---------------------------------------------------------------
  // The new layout wraps names in <faceplate-hovercard>, which opens when anything inside it is hovered,
  // so the icon goes after the wrapper rather than after the link.
  // check: the icon may land on the line below the name, so its position needs a look.
  function iconSpot(link) {
    const card = link.closest("faceplate-hovercard");
    const inPopup = card && link.closest('[slot="content"]') && card.contains(link.closest('[slot="content"]'));
    const outside = card && !inPopup && !card.hasAttribute("slot");
    return { after: outside ? card : link, check: outside || (!inPopup && !!link.closest('[slot="credit-bar"]')) };
  }
  const stopAt = "shreddit-post,shreddit-comment,[id^='feed-post-credit-bar-']"; // never move an icon out of these

  // ---- names on new-layout feed posts ------------------------------------------------
  // The home feed credits a post to its subreddit only, though <shreddit-post> still names the author.
  // Add a "u/name" link after the timestamp; the normal scan then gives it a tag icon like any other.
  function addAuthorNames() {
    for (const post of document.querySelectorAll("shreddit-post[author]")) {
      const author = post.getAttribute("author");
      const bar = post.querySelector('[slot="credit-bar"] [id^="feed-post-credit-bar-"]');
      if (!bar || bar.closest("shreddit-post") !== post) continue;
      const ours = bar.querySelector(`[${DONE}="author"]`);
      if (ours) {
        if (ours.dataset.name === author) continue;
        ours.remove(); // the page re-used this element for another post
      }
      if (!NAME.test(author)) continue; // "[deleted]" and the like
      // Subreddit feeds already show the author.
      const shown = [...bar.querySelectorAll("a[href]")].some((a) => {
        const m = USER_HREF.exec(a.getAttribute("href"));
        return m && m[1].toLowerCase() === author.toLowerCase();
      });
      if (shown) continue;
      const wrap = document.createElement("span");
      wrap.setAttribute(DONE, "author");
      wrap.dataset.name = author;
      // A full-size link covers the whole card, so ours must sit above it to be clickable.
      wrap.style.cssText = "position:relative;z-index:1;pointer-events:auto;display:inline-flex;align-items:center;white-space:nowrap;margin-left:4px";
      const link = document.createElement("a");
      link.href = `/user/${author}/`;
      link.textContent = `u/${author}`;
      link.style.cssText = "color:inherit;text-decoration:none;margin-left:4px";
      wrap.append("\u2022", link);
      const time = bar.querySelector("faceplate-timeago");
      if (time) time.after(wrap); else bar.append(wrap);
    }
  }

  // ---- the account being used on this site ----------------------------------------------
  // New layout: stated on <shreddit-app> (seen on a real page, Dec 2026). Old layout: the name at the top right.
  function signedInAs() {
    const app = document.querySelector("body > shreddit-app[logged-in-username]");
    if (app) {
      const name = app.getAttribute("logged-in-username");
      return /^[A-Za-z0-9_-]{3,20}$/.test(name) ? name : null;
    }
    const link = document.querySelector("#header .user > a[href]");
    const m = link && USER_HREF.exec(link.getAttribute("href"));
    return m && link.textContent.trim().toLowerCase() === m[1].toLowerCase() ? m[1] : null;
  }

  // ---- is this still working? ------------------------------------------------------------
  // Counts posts by the elements that hold them, not by their names, so it notices when the names can't be found any more.
  function layout() {
    if (location.hostname === "old.reddit.com") return "old";
    if (location.hostname === "sh.reddit.com" || document.querySelector("shreddit-app,shreddit-post,shreddit-comment")) return "new";
    return document.querySelector(".thing") ? "old" : null; // www can be either
  }
  const DELETED = "[deleted]";
  /** found: everything findAccounts() has returned for links still on the page. */
  function health(found) {
    const old = layout() === "old", authors = found.filter((f) => !f.mention), named = new Set(authors.map((f) => closestAcross(f.a, POST)));
    const count = (selector, skip) => {
      const all = collect(selector).filter((el) => !skip(el) && !closestAcross(el, "shreddit-ad-post,.promotedlink"));
      return [all.length, all.filter((el) => named.has(el)).length];
    };
    // Deleted accounts have no name to find. A new-layout profile lists that person's own posts, which may not repeat the name.
    const gone = old ? (el) => (el.querySelector(".tagline") || el).textContent.includes(DELETED) : (el) => el.getAttribute("author") === DELETED;
    const profile = !old && /^\/(user|u)\//.test(location.pathname);
    // New-layout comments get theirs from elsewhere than posts do, so they're counted apart. Only on the pages where that was
    // seen: a post's comments, signed in. Signed out, only the comments whose menu has loaded have an id.
    const holder = (f) => closestAcross(f.a, POST)?.localName, idOwed = authors.filter((f) => holder(f) && holder(f) !== "shreddit-comment");
    const seenThere = /\/comments\//.test(location.pathname) && document.querySelector("shreddit-app[logged-in-user-id]");
    const commentOwed = seenThere ? authors.filter((f) => holder(f) === "shreddit-comment") : [];
    return {
      posts: profile ? [0, 0] : count(old ? ".thing.link" : "shreddit-post", gone),
      comments: count(old ? ".thing.comment" : "shreddit-comment", gone),
      ids: [idOwed.length, idOwed.filter((f) => f.id).length],
      commentIds: [commentOwed.length, commentOwed.filter((f) => f.id).length],
    };
  }
  // ---- the post or comment a name is on --------------------------------------------------
  // Both layouts say its address on the element that holds it (every one on the captured pages, Dec 2026).
  function sourceOf(link) {
    const at = closestAcross(link, POST), href = at?.getAttribute(at.matches(".thing") ? "data-permalink" : "permalink");
    return href ? { href, comment: at.matches("shreddit-comment,.thing.comment") } : null;
  }

  // ---- voting ------------------------------------------------------------------------------
  // Seen on real pages of both layouts, Dec 2026, for posts and comments. The page changes the buttons while it handles the click.
  //   old layout:  <div class="midcol unvoted|likes|dislikes"> with <div class="arrow up|upmod"> and <div class="arrow down|downmod">
  //   new layout:  <button upvote aria-pressed> and <button downvote aria-pressed>, both in the same shadow root: the post's own, or that
  //                of the comment's <shreddit-comment-action-row>. That element's vote-state doesn't change with a vote.
  /** For a click on a vote button: whose post or comment it is, and read(), which tells how it's voted at that moment. Otherwise null. */
  function voteOn(event) {
    const path = event.composedPath(), button = path.find((n) => n.matches?.("button[upvote],button[downvote],.midcol .arrow"));
    const at = button && path.find((n) => n.matches?.(POST));
    if (!at || at.matches(".promotedlink") || closestAcross(at, "shreddit-ad-post")) return null;
    const username = at.getAttribute(at.matches(".thing") ? "data-author" : "author") || "";
    if (!NAME.test(username) || username.toLowerCase() === (signedInAs() || "").toLowerCase()) return null;
    const midcol = button.closest(".midcol"), root = button.getRootNode(), pressed = (which) => root.querySelector(`button[${which}]`)?.getAttribute("aria-pressed") === "true";
    const read = midcol ? () => ({ up: midcol.classList.contains("likes"), down: midcol.classList.contains("dislikes") }) : () => ({ up: pressed("upvote"), down: pressed("downvote") });
    return { username, at, read };
  }
  return { platform: "reddit", layout, health, sourceOf, voteOn, findAccounts, iconSpot, stillThere, stopAt, signedInAs, beforeScan: addAuthorNames };
};
