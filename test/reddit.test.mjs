// The pages imitate the structure of real ones (Dec 2026). Every name and id is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const DONE = 'data-test';
const ME = 't2_me1';

function open(html, url = 'https://www.reddit.com/r/test/comments/x/x/') {
	const w = new JSDOM(`<!doctype html><body>${html}</body>`, { runScripts: 'outside-only', url }).window;
	w.eval(read('page.js'));
	w.eval(read('reddit.js'));
	const { closestAcross, collector } = w.userTaggerPage;
	const site = w.userTaggerSite({ DONE, closestAcross, collect: collector({ skip: DONE }) });
	return { w, d: w.document, site };
}
const app = (html, attrs = `logged-in-user-id="${ME}" logged-in-username="Me_Myself"`) => `<shreddit-app ${attrs}><main>${html}</main></shreddit-app>`;
const post = (name, id, credit = `<a href="/user/${name}/">${name}</a>`) => `<shreddit-post author="${name}" author-id="t2_${id}" permalink="/r/test/comments/${id}/x/">
	<span slot="credit-bar"><span id="feed-post-credit-bar-t3_${id}">${credit}<faceplate-timeago></faceplate-timeago></span></span></shreddit-post>`;
const menu = (name, id) => `<shreddit-overflow-menu author-name="${name}" author-id="t2_${id}"></shreddit-overflow-menu>`;
const comment = (name, inside = '') => `<shreddit-comment author="${name}" permalink="/r/test/comments/x/comment/${name}/">
	<faceplate-hovercard><a href="/user/${name}/">${name}</a></faceplate-hovercard>${inside}</shreddit-comment>`;
const thing = (name, id, kind = 'comment', vote = 'unvoted') => `<div class="thing ${kind}" data-author="${name}" data-author-fullname="t2_${id}" data-permalink="/r/test/comments/${id}/x/">
	<div class="midcol ${vote}"><div class="arrow up"></div><div class="arrow down"></div></div>
	<p class="tagline"><a class="author" href="https://old.reddit.com/user/${name}">${name}</a></p></div>`;
const people = page => [...page.site.findAccounts()].map(({ username, id, mention }) => `${username}=${id || '-'}${mention ? ' mentioned' : ''}`);

test('new layout: authors of posts and comments, with ids', () => {
	assert.deepEqual(people(open(app(post('Ann_1', 'ann') + comment('Bob_2', menu('Bob_2', 'bob')) + comment('Cat_3')))), ['Ann_1=ann', 'Bob_2=bob', 'Cat_3=-']);
});

test('old layout: authors, with ids', () => {
	const page = open(thing('Ann_1', 'ann', 'link') + thing('Bob_2', 'bob'), 'https://old.reddit.com/r/test/');
	assert.deepEqual(people(page), ['Ann_1=ann', 'Bob_2=bob']);
	assert.equal(page.site.layout(), 'old');
});

test('names inside open shadow roots are found', () => {
	const page = open(app('<shreddit-post author="Ann_1" author-id="t2_ann"></shreddit-post>'));
	page.d.querySelector('shreddit-post').attachShadow({ mode: 'open' }).innerHTML = '<a href="/user/Ann_1/">u/Ann_1</a>';
	assert.deepEqual(people(page), ['Ann_1=ann']);
});

test('no id is borrowed from a reply, another person or the viewer', () => {
	assert.deepEqual(people(open(app(comment('Bob_2', comment('Cat_3', menu('Cat_3', 'cat')))))), ['Bob_2=-', 'Cat_3=cat']);
	assert.deepEqual(people(open(app(comment('Bob_2', menu('Cat_3', 'cat'))))), ['Bob_2=-']);
	assert.deepEqual(people(open(app(comment('Bob_2', menu('Bob_2', 'me1'))))), ['Bob_2=-']);
	assert.deepEqual(people(open(app(comment('Bob_2', menu('Bob_2', 'same')) + comment('Cat_3', menu('Cat_3', 'same'))))), ['Bob_2=-', 'Cat_3=-']);
});

test('mentions are marked, and don\'t get the id of the comment\'s author', () => {
	assert.deepEqual(people(open(app(comment('Bob_2', `${menu('Bob_2', 'bob')}<div class="md"><p><a href="/user/Dan_4/">u/Dan_4</a></p></div>`)))), ['Bob_2=bob', 'Dan_4=- mentioned']);
});

test('ads, avatars, menus and handled links are skipped', () => {
	const page = open(app(`<nav><a href="/user/Nav_1/">Nav_1</a></nav><shreddit-ad-post author="Ad_1"><a href="/user/Ad_1/">Ad_1</a></shreddit-ad-post>
		${post('Ann_1', 'ann', '<a href="/user/Ann_1/"><img></a><a href="/user/Ann_1/">Ann_1</a>')}`));
	const [found, ...rest] = page.site.findAccounts();
	assert.equal(rest.length, 0);
	found.a.setAttribute(DONE, '1');
	assert.equal(page.site.findAccounts().length, 0);
});

test('a feed post that leaves out its author gets the name once', () => {
	const page = open(app(post('Ann_1', 'ann', '<a href="/r/test/">r/test</a>')), 'https://www.reddit.com/');
	page.site.beforeScan();
	page.site.beforeScan();
	assert.equal(page.d.querySelectorAll(`[${DONE}="author"]`).length, 1);
	assert.deepEqual(people(page), ['Ann_1=ann']);
});

test('icons go outside the hovercard, and the source is the post or comment', () => {
	const page = open(app(comment('Bob_2')));
	const [{ a }] = page.site.findAccounts();
	assert.equal(page.site.iconSpot(a).after.localName, 'faceplate-hovercard');
	assert.equal(page.site.sourceOf(a).href, '/r/test/comments/x/comment/Bob_2/');
	assert.equal(page.site.sourceOf(a).comment, true);
});

test('votes on both layouts', () => {
	const clicked = (page, button) => {
		let vote = null;
		page.d.addEventListener('click', e => { vote = page.site.voteOn(e); }, { once: true });
		button.dispatchEvent(new page.w.MouseEvent('click', { bubbles: true, composed: true }));
		return vote && [vote.username, vote.read().up, vote.read().down];
	};
	const old = open(thing('Bob_2', 'bob', 'comment', 'likes'), 'https://old.reddit.com/r/test/');
	assert.deepEqual(clicked(old, old.d.querySelector('.arrow.up')), ['Bob_2', true, false]);

	const voting = name => {
		const page = open(app(`<shreddit-post author="${name}"></shreddit-post>`));
		const root = page.d.querySelector('shreddit-post').attachShadow({ mode: 'open' });
		root.innerHTML = '<button upvote aria-pressed="false"></button><button downvote aria-pressed="true"></button>';
		return clicked(page, root.querySelector('[downvote]'));
	};
	assert.deepEqual(voting('Bob_2'), ['Bob_2', false, true]);
	assert.equal(voting('Me_Myself'), null);
});

test('who is signed in', () => {
	assert.equal(open(app('')).site.signedInAs(), 'Me_Myself');
	assert.equal(open(app('', '')).site.signedInAs(), null);
	assert.equal(open('<div id="header"><span class="user"><a href="https://old.reddit.com/user/Me_Myself/">Me_Myself</a></span></div>').site.signedInAs(), 'Me_Myself');
});

test('health notices authors that can\'t be found', () => {
	const page = open(app(comment('Bob_2') + '<shreddit-comment author="Cat_3"></shreddit-comment><shreddit-comment author="[deleted]"></shreddit-comment>'));
	assert.deepEqual([...page.site.health(page.site.findAccounts()).comments], [2, 1]);
});
