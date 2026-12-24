export function initializeChatEvents({ root, controller, signal }) {
    const { actions, view } = controller;
    const getElement = selector => root.querySelector(selector) || document.querySelector(selector);
    const listen = (target, type, listener, options = {}) => {
        target?.addEventListener(type, listener, { ...options, signal });
    };
    const input = root.querySelector('#chat-input');
    const messages = root.querySelector('#chat-messages');
    const imageInput = root.querySelector('#chat-image-file-input');
    const pollModal = getElement('#chat-poll-modal');
    const imageViewer = getElement('#chat-image-viewer');
    const imageViewerImage = getElement('#chat-image-viewer-image');
    const chatInputTools = root.querySelector('.chat-input-tools');

    listen(root.querySelector('#chat-send-btn'), 'click', () => { void actions.sendMessage(); });
    listen(root.querySelector('#chat-report-btn'), 'click', () => { void actions.reportCurrentChat(); });
    listen(messages, 'scroll', () => view.updateScrollButton(), { passive: true });
    listen(messages, 'click', event => {
        if (!(event.target instanceof Element)) return;
        const profileButton = event.target.closest('[data-chat-profile-uid]');
        if (!profileButton) return;
        event.preventDefault();
        void actions.openMemberProfile(profileButton.dataset.chatProfileUid);
    });
    listen(root.querySelector('#chat-scroll-to-bottom'), 'click', () => {
        messages?.scrollTo({ top: messages.scrollHeight, behavior: 'smooth' });
    });
    listen(input, 'keypress', event => { if (event.key === 'Enter') void actions.sendMessage(); });
    listen(input, 'input', actions.updateTypingState);
    listen(root.querySelector('#chat-reply-cancel-btn'), 'click', () => {
        actions.cancelReply();
        input?.focus();
    });
    listen(root.querySelector('#chat-rooms-list'), 'keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (!(event.target instanceof Element)) return;
        const roomItem = event.target.closest('.chat-room-item[role="button"]');
        if (!roomItem) return;
        event.preventDefault();
        roomItem.click();
    });
    listen(document, 'click', event => {
        if (!actions.hasOpenReactionPicker()) return;
        if (event.target instanceof Element && (event.target.closest('.msg-reaction-picker') || event.target.closest('.msg-react-btn'))) return;
        actions.closeReactionPicker();
    });
    listen(root.querySelector('#toggle-chat-settings-btn'), 'click', () => {
        root.querySelector('#chat-settings-panel')?.classList.toggle('hidden');
    });
    listen(root.querySelector('#chat-image-btn'), 'click', () => imageInput?.click());
    listen(imageInput, 'change', event => { void actions.uploadAttachment(event); });
    listen(root.querySelector('.chat-input-tools-menu'), 'click', event => {
        if (event.target instanceof Element && event.target.closest('button')) chatInputTools.open = false;
    });
    listen(document, 'click', event => {
        if (chatInputTools?.open && !chatInputTools.contains(event.target)) chatInputTools.open = false;
    });
    listen(document, 'keydown', event => {
        if (event.key === 'Escape' && chatInputTools?.open) {
            chatInputTools.open = false;
            chatInputTools.querySelector('summary')?.focus();
        }
        if (event.key === 'Escape' && pollModal && !pollModal.classList.contains('hidden')) actions.closePollModal();
    });
    listen(root.querySelector('#chat-speech-btn'), 'click', () => { void actions.startSpeechRecognition(); });
    listen(root.querySelector('#chat-create-poll-btn'), 'click', () => {
        const question = getElement('#chat-poll-question');
        if (question) question.value = '';
        const status = getElement('#chat-poll-status');
        if (status) status.textContent = '';
        const anonymous = getElement('#chat-poll-anonymous');
        const multiple = getElement('#chat-poll-multiple');
        if (anonymous) anonymous.checked = false;
        if (multiple) multiple.checked = false;
        actions.clearPollImageSelection();
        actions.resetPollOptions();
        pollModal?.classList.remove('hidden');
        question?.focus();
    });
    listen(getElement('#chat-poll-image-btn'), 'click', () => getElement('#chat-poll-image-input')?.click());
    listen(getElement('#chat-poll-image-input'), 'change', actions.handleImageSelection);
    listen(getElement('#chat-poll-image-remove-btn'), 'click', actions.clearPollImageSelection);
    listen(getElement('#close-chat-poll-modal-btn'), 'click', actions.closePollModal);
    listen(pollModal, 'click', event => { if (event.target === pollModal) actions.closePollModal(); });
    listen(getElement('#chat-poll-add-option-btn'), 'click', () => actions.addPollOption());
    listen(getElement('#chat-poll-submit-btn'), 'click', () => { void actions.submitPoll(); });
    listen(root.querySelector('#new-chat-btn'), 'click', actions.openNewChatModal);
    listen(getElement('#modal-create-tag-btn'), 'click', () => { void actions.createChannel(); });
    listen(document, 'visibilitychange', actions.handleVisibilityOrFocus);
    listen(window, 'focus', actions.handleVisibilityOrFocus);
    listen(window, 'pagehide', actions.handlePageHide);
    listen(window, 'pageshow', actions.handlePageShow);
    listen(document, 'click', event => {
        if (typeof Element === 'undefined' || !(event.target instanceof Element)) return;
        const image = event.target.closest('img.chat-image, img.chat-poll-image');
        const source = image?.currentSrc || image?.src;
        if (!image || !source || !imageViewer || !imageViewerImage || imageViewer.open) return;
        event.preventDefault();
        event.stopPropagation();
        imageViewerImage.src = source;
        imageViewerImage.alt = image.alt || 'Chatbild';
        history.pushState({
            ...(history.state || {}),
            huettenPortal: true,
            tab: 'chat',
            overlay: 'chat-image'
        }, '', location.href);
        imageViewer.showModal();
    }, { capture: true });
    listen(getElement('#chat-image-viewer-close'), 'click', () => {
        if (history.state?.huettenPortal && history.state.overlay === 'chat-image') history.back();
        else imageViewer?.close();
    });
    listen(imageViewer, 'close', () => {
        imageViewerImage?.removeAttribute('src');
        if (history.state?.huettenPortal && history.state.overlay === 'chat-image') history.back();
    });

    return { destroy: () => signal?.abort() };
}