import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBlogController } from '../src/tabs/blog/blog-controller.js';
import { initializeBlogHomeActivity } from '../src/tabs/blog/home-activity.js';
import { createBlogRepository } from '../src/tabs/blog/repositories/blog-repository.js';
import { createBlogService } from '../src/tabs/blog/services/blog-service.js';
import { renderBlogContent } from '../src/tabs/blog/ui/blog-view.js';

const blogIndex = await readFile(new URL('../src/tabs/blog/index.js', import.meta.url), 'utf8');
const homeIndex = await readFile(new URL('../src/tabs/home/index.js', import.meta.url), 'utf8');
const router = await readFile(new URL('../src/core/router.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const admin = await readFile(new URL('../admin.js', import.meta.url), 'utf8');

function makeFirestore() {
    const calls = [];
    const listeners = [];
    const firestore = {
        addDoc: async (reference, value) => {
            calls.push({ method: 'addDoc', reference, value });
            return { id: 'created-post' };
        },
        collection: (...segments) => ({ kind: 'collection', segments }),
        deleteDoc: async reference => calls.push({ method: 'deleteDoc', reference }),
        doc: (...segments) => ({ kind: 'document', segments }),
        getDoc: async reference => {
            calls.push({ method: 'getDoc', reference });
            return { exists: () => true, data: () => ({ title: 'Existing post' }) };
        },
        getDocs: async reference => {
            calls.push({ method: 'getDocs', reference });
            return { docs: [], empty: true };
        },
        limit: value => ({ kind: 'limit', value }),
        onSnapshot: (reference, next, error) => {
            const listener = { reference, next, error, unsubscribed: false };
            listeners.push(listener);
            return () => { listener.unsubscribed = true; };
        },
        orderBy: (...args) => ({ kind: 'orderBy', args }),
        query: (reference, ...constraints) => ({ kind: 'query', reference, constraints }),
        serverTimestamp: () => 'server-timestamp',
        setDoc: async (reference, value) => calls.push({ method: 'setDoc', reference, value }),
        updateDoc: async (reference, value) => calls.push({ method: 'updateDoc', reference, value })
    };
    return { calls, listeners, firestore };
}

test('repository keeps the current Blog collections, ordering, timestamp and document fields', async () => {
    const { calls, listeners, firestore } = makeFirestore();
    const repository = createBlogRepository({ db: 'database', firestore });
    let reactions;
    let comments;

    repository.subscribePosts(() => {}, () => {});
    repository.subscribeReactions('post-1', value => { reactions = value; }, () => {});
    repository.subscribeComments('post-1', value => { comments = value; }, () => {});
    listeners[1].next({ docs: [{ id: 'uid-1', data: () => ({ userId: 'uid-1', reaction: 'like' }) }] });
    listeners[2].next({ docs: [{ id: 'comment-1', data: () => ({ text: 'Hallo' }) }] });
    await repository.createPost({ title: 'Neu', createdAt: 'server-timestamp' });
    await repository.updatePost('post-1', { title: 'Geändert', updatedAt: 'server-timestamp' });
    await repository.deletePost('post-1');
    await repository.setReaction('post-1', 'uid-1', 'love');
    await repository.deleteReaction('post-1', 'uid-1');
    await repository.addComment('post-1', { text: 'Kommentar' });
    await repository.deleteComment('post-1', 'comment-1');

    assert.deepEqual(listeners[0].reference.constraints, [
        { kind: 'orderBy', args: ['createdAt', 'desc'] }
    ]);
    assert.deepEqual(listeners[2].reference.constraints, [
        { kind: 'orderBy', args: ['createdAt', 'desc'] },
        { kind: 'limit', value: 25 }
    ]);
    assert.deepEqual(reactions, [{ id: 'uid-1', userId: 'uid-1', reaction: 'like' }]);
    assert.deepEqual(comments, [{ id: 'comment-1', text: 'Hallo' }]);
    assert.deepEqual(calls.find(call => call.method === 'addDoc').reference.segments, ['database', 'blogs']);
    assert.deepEqual(calls.filter(call => call.method === 'updateDoc')[0].value, {
        title: 'Geändert',
        updatedAt: 'server-timestamp'
    });
    assert.deepEqual(calls.find(call => call.method === 'setDoc').value, {
        userId: 'uid-1',
        reaction: 'love',
        updatedAt: 'server-timestamp'
    });
});

test('service publishes and edits as an admin and dispatches the Blog notification type', async () => {
    let profile = { role: 'admin', name: 'Hütten-Team' };
    const user = { uid: 'admin-1', email: 'admin@example.org' };
    const writes = [];
    const notifications = [];
    const repository = {
        serverTimestamp: () => 'server-timestamp',
        createPost: async post => { writes.push({ kind: 'create', post }); return { id: 'post-new' }; },
        updatePost: async (id, post) => writes.push({ kind: 'update', id, post }),
        getPosts: async () => ({ empty: false }),
        deletePost: async id => writes.push({ kind: 'delete', id })
    };
    const service = createBlogService({
        repository,
        getCurrentUser: () => user,
        getProfile: () => profile,
        getUsers: () => [{ id: 'member-1' }, { id: 'member-2' }],
        dispatchNotifications: async (...args) => {
            notifications.push(args);
            return { email: 2 };
        }
    });

    const published = await service.savePost({ title: 'Neuigkeiten', content: '**Text** {{date}}' });
    assert.equal(writes[0].kind, 'create');
    assert.match(writes[0].post.content, /^\*\*Text\*\* \d{2}\.\d{2}\.\d{4}$/);
    assert.deepEqual(writes[0].post, {
        title: 'Neuigkeiten',
        content: writes[0].post.content,
        author: 'Hütten-Team',
        createdAt: 'server-timestamp'
    });
    assert.equal(published.blogId, 'post-new');
    assert.equal(published.action, 'veröffentlicht');
    assert.equal(notifications[0][0], user);
    assert.equal(notifications[0][1], 'blog');
    assert.deepEqual(notifications[0][2], ['member-1', 'member-2']);
    assert.equal(notifications[0][3], 'Neuer Blogbeitrag: Neuigkeiten');
    assert.deepEqual(notifications[0][5], { blogId: 'post-new' });
    assert.notEqual(notifications[0][1], 'invitation');

    await service.savePost({ blogId: 'post-old', title: 'Aktualisiert', content: 'Neuer Text' });
    assert.deepEqual(writes[1], {
        kind: 'update',
        id: 'post-old',
        post: {
            title: 'Aktualisiert',
            content: 'Neuer Text',
            author: 'Hütten-Team',
            updatedAt: 'server-timestamp'
        }
    });
    assert.equal(notifications[1][1], 'blog');
    assert.equal(notifications[1][3], 'Blogbeitrag aktualisiert: Aktualisiert');

    profile = { role: 'member' };
    await assert.rejects(service.savePost({ title: 'Verboten', content: 'Text' }), /Administratoren/);
    await assert.rejects(service.deletePost('post-old'), /Administratoren/);
    assert.equal(writes.length, 2);
    profile = { role: 'admin' };
    await service.deletePost('post-old');
    assert.deepEqual(writes[2], { kind: 'delete', id: 'post-old' });
});

test('service restricts comment deletion to its author or an admin', async () => {
    let profile = { role: 'member' };
    const calls = [];
    const service = createBlogService({
        repository: {
            serverTimestamp: () => 'server-timestamp',
            addComment: async (...args) => calls.push(['add', ...args]),
            deleteComment: async (...args) => calls.push(['delete', ...args])
        },
        getCurrentUser: () => ({ uid: 'member-1' }),
        getProfile: () => profile,
        getUsers: () => [],
        dispatchNotifications: async () => null
    });

    await service.addComment('post-1', '  Hallo  ');
    assert.deepEqual(calls[0], ['add', 'post-1', {
        userId: 'member-1',
        text: 'Hallo',
        createdAt: 'server-timestamp'
    }]);
    await assert.rejects(service.deleteComment('post-1', { id: 'comment-2', userId: 'member-2' }), /nicht löschen/);
    profile = { role: 'admin' };
    await service.deleteComment('post-1', { id: 'comment-2', userId: 'member-2' });
    assert.deepEqual(calls[1], ['delete', 'post-1', 'comment-2']);
});

test('Blog controller starts and disposes post, reaction and comment listeners with the route signal', () => {
    const abortController = new AbortController();
    const listeners = [];
    const renderedPosts = [];
    const renderedInteractions = [];
    const repository = {
        subscribePosts(next) {
            const listener = { kind: 'posts', id: '', next, unsubscribed: false };
            listeners.push(listener);
            return () => { listener.unsubscribed = true; };
        },
        subscribeReactions(id, next) {
            const listener = { kind: 'reactions', id, next, unsubscribed: false };
            listeners.push(listener);
            return () => { listener.unsubscribed = true; };
        },
        subscribeComments(id, next) {
            const listener = { kind: 'comments', id, next, unsubscribed: false };
            listeners.push(listener);
            return () => { listener.unsubscribed = true; };
        }
    };
    const view = {
        renderPosts: snapshot => renderedPosts.push(snapshot),
        renderInteractions: id => renderedInteractions.push(id),
        setStatus() {},
        setCommentStatus() {}
    };
    const controller = createBlogController({ repository, view, signal: abortController.signal });
    controller.start();
    const posts = listeners[0];
    posts.next({ docs: [{ id: 'post-1' }] });
    listeners[1].next([{ id: 'uid-1', userId: 'uid-1', reaction: 'like' }]);
    listeners[2].next([{ id: 'comment-1', text: 'Hallo' }]);
    assert.equal(controller.reactionsFor('post-1').length, 1);
    assert.equal(controller.commentsFor('post-1').length, 1);

    posts.next({ docs: [] });
    assert.equal(listeners[1].unsubscribed, true);
    assert.equal(listeners[2].unsubscribed, true);
    assert.deepEqual(controller.reactionsFor('post-1'), []);
    assert.equal(controller.commentsFor('post-1'), undefined);

    posts.next({ docs: [{ id: 'post-2' }] });
    abortController.abort();
    assert.equal(listeners[0].unsubscribed, true);
    assert.equal(listeners[3].unsubscribed, true);
    assert.equal(listeners[4].unsubscribed, true);
    posts.next({ docs: [] });
    listeners[3].next([{ id: 'late' }]);
    assert.equal(renderedPosts.length, 3);
    assert.deepEqual(renderedInteractions, ['post-1', 'post-1']);
});

test('Home Blog preview subscribes and cleans up without retaining a stale view', () => {
    const { firestore, listeners } = makeFirestore();
    const abortController = new AbortController();
    const container = { innerHTML: '' };
    let cleanup;
    initializeBlogHomeActivity(container, { db: 'database', firestore }, {
        signal: abortController.signal,
        registerCleanup: callback => { cleanup = callback; }
    });
    assert.match(container.innerHTML, /Beiträge werden geladen/);
    listeners[0].next({
        empty: false,
        docs: [{ data: () => ({ title: 'Sommerfest', author: 'Team' }) }]
    });
    assert.match(container.innerHTML, /Sommerfest/);
    cleanup();
    listeners[0].next({ empty: true, docs: [] });
    assert.match(container.innerHTML, /Sommerfest/);
    assert.equal(listeners[0].unsubscribed, true);
});

test('Blog Markdown preview uses shared formatting, date tokens and private image helpers', () => {
    const rendered = renderBlogContent('## Hüttenabend\n\n**Willkommen**\n\n{{date}}');
    assert.match(rendered, /<h2>Hüttenabend<\/h2>/);
    assert.match(rendered, /<strong>Willkommen<\/strong>/);
    assert.doesNotMatch(rendered, /\{\{date\}\}/);

    const privateMedia = renderBlogContent('![Foto](https://media.example/private/photo)', {
        imageSourceAttribute: url => `src="private:${url}"`
    });
    assert.match(privateMedia, /src="private:https:\/\/media\.example\/private\/photo"/);
    assert.match(privateMedia, /loading="lazy"/);
});

test('Blog is a routed feature and app.js/admin.js no longer own its implementation', () => {
    assert.match(router, /blog:\s*\(\)\s*=>\s*import\("\.\.\/tabs\/blog\/index\.js"\)/);
    assert.match(blogIndex, /createBlogRepository/);
    assert.match(blogIndex, /createBlogService/);
    assert.match(blogIndex, /initializeBlogEvents/);
    assert.match(blogIndex, /context\.registerCleanup\(cleanup\)/);
    assert.doesNotMatch(blogIndex, /createLegacyTab/);
    assert.match(homeIndex, /import\('\.\.\/blog\/home-activity\.js'\)/);
    assert.doesNotMatch(app, /function renderBlogList|window\.editBlog|window\.deleteBlog|function loadBlogs/);
    assert.doesNotMatch(admin, /collection\(db,\s*['"]blogs['"]\)|window\.editBlog/);
});