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
    listen(root.querySelector('#chat-call-btn'), 'click', () => { void actions.startDirectCall(); });
    listen(root.querySelector('#chat-video-call-btn'), 'click', () => { void actions.startVideoDirectCall(); });
    listen(root.querySelector('#chat-call-accept-btn'), 'click', () => { void actions.acceptIncomingCall(); });
    listen(root.querySelector('#chat-call-decline-btn'), 'click', () => { void actions.declineIncomingCall(); });
    listen(root.querySelector('#chat-call-hangup-btn'), 'click', actions.hangupCall);
    listen(root.querySelector('#chat-voice-record-btn'), 'click', () => { void actions.startVoiceRecording(); });
    listen(root.querySelector('#chat-voice-stop-btn'), 'click', () => { void actions.stopVoiceRecording(); });
    listen(root.querySelector('#chat-voice-cancel-btn'), 'click', () => { void actions.cancelVoiceRecording(); });
    listen(root.querySelector('#chat-voice-send-btn'), 'click', () => { void actions.sendVoiceDraft(); });
    listen(root.querySelector('#chat-voice-rerecord-btn'), 'click', () => {
        void actions.cancelVoiceRecording().then(() => actions.startVoiceRecording());
    });
    listen(messages, 'scroll', () => view.updateScrollButton(), { passive: true });
    listen(messages, 'play', event => {
        if (!(event.target instanceof HTMLAudioElement)) return;
        messages.querySelectorAll('audio').forEach(audio => {
            if (audio !== event.target) audio.pause();
        });
    }, { capture: true });
    const updateVoicePlaybackStatus = (event, status, message = '') => {
        const audio = event.target;
        if (!(audio instanceof HTMLAudioElement) || !audio.classList.contains('chat-voice-message')) return;
        audio.dataset.playbackState = status;
        const statusElement = audio.parentElement?.querySelector('.chat-voice-message-status');
        if (statusElement) statusElement.textContent = message;
    };
    listen(messages, 'loadstart', event => updateVoicePlaybackStatus(event, 'loading', 'Sprachnachricht wird geladen …'), { capture: true });
    listen(messages, 'waiting', event => updateVoicePlaybackStatus(event, 'loading', 'Audio wird nachgeladen …'), { capture: true });
    listen(messages, 'canplay', event => updateVoicePlaybackStatus(event, 'ready'), { capture: true });
    listen(messages, 'error', event => updateVoicePlaybackStatus(event, 'error', 'Audio konnte nicht geladen werden. Prüfe deine Verbindung.'), { capture: true });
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
    listen(root.querySelector('#chat-gif-btn'), 'click', () => actions.openChatMediaPicker('gif'));
    listen(root.querySelector('#chat-sticker-btn'), 'click', () => actions.openChatMediaPicker('sticker'));
    listen(root.querySelector('#chat-media-tabs'), 'click', event => {
        if (!(event.target instanceof Element)) return;
        const type = event.target.closest('[data-chat-media-type]')?.dataset.chatMediaType;
        if (type) actions.setChatMediaType(type);
    });
    listen(root.querySelector('#chat-media-search'), 'input', event => actions.searchChatMedia(event.target.value));
    listen(root.querySelector('#chat-media-results'), 'click', event => {
        if (!(event.target instanceof Element)) return;
        const id = event.target.closest('[data-chat-media-id]')?.dataset.chatMediaId;
        if (id) void actions.sendChatMedia(id);
    });
    listen(root.querySelector('.chat-input-tools-menu'), 'click', event => {
        if (event.target instanceof Element && event.target.closest('button')) chatInputTools.open = false;
    });
    listen(document, 'click', event => {
        if (chatInputTools?.open && !chatInputTools.contains(event.target)) chatInputTools.open = false;
        const stickerPicker = root.querySelector('#chat-sticker-picker');
        if (!stickerPicker || stickerPicker.classList.contains('hidden')) return;
        const path = event.composedPath?.() || [];
        const isPickerClick = path.includes(stickerPicker) || Boolean(event.target && stickerPicker.contains(event.target));
        const isPickerTriggerClick = event.target instanceof Element && event.target.closest('#chat-sticker-btn, #chat-gif-btn');
        if (!isPickerClick && !isPickerTriggerClick) stickerPicker.classList.add('hidden');
    });
    listen(document, 'keydown', event => {
        if (event.key === 'Escape' && chatInputTools?.open) {
            chatInputTools.open = false;
            chatInputTools.querySelector('summary')?.focus();
        }
        if (event.key === 'Escape') {
            const stickerPicker = root.querySelector('#chat-sticker-picker');
            if (!stickerPicker?.classList.contains('hidden')) {
                stickerPicker.classList.add('hidden');
                root.querySelector('#chat-sticker-btn')?.focus();
            }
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
        const image = event.target.closest('img.chat-image, img.chat-gif, img.chat-poll-image');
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