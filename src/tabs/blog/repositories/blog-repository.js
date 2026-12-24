function snapshotItems(snapshot) {
    return snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
}

export function createBlogRepository({ db, firestore }) {
    const {
        addDoc,
        collection,
        deleteDoc,
        doc,
        getDoc,
        getDocs,
        limit,
        onSnapshot,
        orderBy,
        query,
        serverTimestamp,
        setDoc,
        updateDoc
    } = firestore;

    const postsQuery = () => query(collection(db, 'blogs'), orderBy('createdAt', 'desc'));

    return {
        subscribePosts(next, error) {
            return onSnapshot(postsQuery(), next, error);
        },
        subscribeReactions(blogId, next, error) {
            return onSnapshot(
                collection(db, 'blogs', blogId, 'reactions'),
                snapshot => next(snapshotItems(snapshot)),
                error
            );
        },
        subscribeComments(blogId, next, error) {
            return onSnapshot(
                query(collection(db, 'blogs', blogId, 'comments'), orderBy('createdAt', 'desc'), limit(25)),
                snapshot => next(snapshotItems(snapshot)),
                error
            );
        },
        getPosts() {
            return getDocs(postsQuery());
        },
        getPost(blogId) {
            return getDoc(doc(db, 'blogs', blogId));
        },
        createPost(post) {
            return addDoc(collection(db, 'blogs'), post);
        },
        updatePost(blogId, post) {
            return updateDoc(doc(db, 'blogs', blogId), post);
        },
        deletePost(blogId) {
            return deleteDoc(doc(db, 'blogs', blogId));
        },
        setReaction(blogId, userId, reaction) {
            return setDoc(doc(db, 'blogs', blogId, 'reactions', userId), {
                userId,
                reaction,
                updatedAt: serverTimestamp()
            });
        },
        deleteReaction(blogId, userId) {
            return deleteDoc(doc(db, 'blogs', blogId, 'reactions', userId));
        },
        addComment(blogId, comment) {
            return addDoc(collection(db, 'blogs', blogId, 'comments'), comment);
        },
        deleteComment(blogId, commentId) {
            return deleteDoc(doc(db, 'blogs', blogId, 'comments', commentId));
        },
        serverTimestamp
    };
}