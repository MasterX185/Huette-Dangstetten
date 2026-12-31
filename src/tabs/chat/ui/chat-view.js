import { forEachLaterMessageReader, indexReadReceiptsByMessageIndex } from '../read-receipt-index.js';
import { getChatRoomPathSegment } from '../chat-rooms.js';
import { isChatStickerEmoji } from '../services/chat-stickers.mjs';
import { isTrustedChatGifUrl } from '../services/chat-gif-search.mjs';

export function getChatProfileUid(message, users = []) {
    const senderUid = typeof message?.senderUid === 'string' ? message.senderUid : '';
    const senderEmail = typeof message?.senderEmail === 'string' ? message.senderEmail.toLowerCase() : '';
    let sender = users.find(user =>
        (senderUid && user.id === senderUid) ||
        (senderEmail && typeof user.email === 'string' && user.email.toLowerCase() === senderEmail)
    );
    if (!sender && typeof message?.senderName === 'string') {
        const normalizeName = value => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');
        const senderName = normalizeName(message.senderName);
        const matches = users.filter(user => [user.name, user.displayName]
            .some(name => typeof name === 'string' && normalizeName(name) === senderName));
        if (matches.length === 1) sender = matches[0];
    }
    return typeof sender?.id === 'string' && sender.id ? sender.id : '';
}

export function createChatView({ root, mediaHelpers, escapeHtml, getAvatarMarkup, renderTagsHtml }) {
    const messagesContainer = root.querySelector('#chat-messages');

    function getPresenceIndicatorState(presence, userId, presenceByUid = presence.getPresenceMap()) {
        const state = presence.getPresenceState?.(userId);
        if (state) return state;
        const record = presenceByUid?.get(userId);
        if (!record) return 'unknown';
        return record.isOnline ? 'online' : record.lastSeen ? 'offline' : 'unknown';
    }

    function renderRooms({ rooms, users, profile, currentUser, currentRoom, presence, unreadCounts, onSelect }) {
        const container = root.querySelector('#chat-rooms-list');
        if (!container) return;
        const fragment = document.createDocumentFragment();
        const appendRoom = ({ id, title, subtitle, avatar, presenceUid, accessibleLabel }) => {
            const item = document.createElement('div');
            const isActive = currentRoom === id;
            item.className = `chat-room-item ${isActive ? 'active' : ''}`;
            item.dataset.roomId = id;
            item.dataset.accessibleLabel = accessibleLabel || title;
            if (presenceUid) item.dataset.presenceUid = presenceUid;
            item.setAttribute('role', 'button');
            item.tabIndex = 0;
            if (isActive) item.setAttribute('aria-current', 'page');
            const unread = unreadCounts.get(id) || 0;
            const presenceLabel = presenceUid ? presence.getPresenceLabel(presenceUid) : subtitle;
            item.setAttribute('aria-label', [accessibleLabel || title, presenceUid ? presenceLabel : '', unread > 0
                ? `${unread} ungelesene Nachricht${unread === 1 ? '' : 'en'}`
                : ''].filter(Boolean).join('. '));
            const presenceState = presenceUid ? getPresenceIndicatorState(presence, presenceUid) : 'unknown';
            item.innerHTML = `
                <div class="room-avatar-wrap">
                    <div class="room-avatar">${avatar}</div>
                    ${presenceUid ? `<span class="presence-dot ${presenceState}" aria-hidden="true"></span>` : ''}
                </div>
                <div class="room-meta">
                    <div class="room-name-row">
                        <div class="room-name">${escapeHtml(title)}</div>
                        <span class="chat-room-unread${unread > 0 ? '' : ' hidden'}" data-room-unread="${escapeHtml(id)}">${unread > 99 ? '99+' : unread}</span>
                    </div>
                    <div class="room-sub">${escapeHtml(presenceLabel || '')}</div>
                </div>`;
            item.addEventListener('click', () => onSelect(id, title, subtitle || '', avatar));
            fragment.appendChild(item);
        };

        appendRoom({
            id: 'global',
            title: 'Hütten-Hauptchat',
            subtitle: 'Öffentlicher Raum für alle',
            accessibleLabel: 'Hütten-Hauptchat, öffentlicher Raum für alle',
            avatar: '<svg class="icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>'
        });

        rooms.filter(room => room.id.startsWith('tag_')).forEach(room => {
            const tagName = room.id.slice(4);
            appendRoom({
                id: room.id,
                title: `# ${tagName}`,
                subtitle: 'Gruppen-Kanal',
                accessibleLabel: `Gruppen-Kanal ${tagName}`,
                avatar: '<svg class="icon" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>'
            });
        });

        users.forEach(user => {
            if (user.id === currentUser?.uid || !user.email) return;
            const room = rooms.find(candidate => candidate.id === `dm_${[currentUser?.email, user.email].sort().join('_')}`);
            if (!room) return;
            appendRoom({
                id: room.id,
                title: user.name || user.email,
                subtitle: 'Privater Chat',
                presenceUid: user.id,
                accessibleLabel: `Privater Chat mit ${user.name || user.email}`,
                avatar: getAvatarMarkup(user)
            });
        });
        container.replaceChildren(fragment);
    }

    function getMessageReadStateHtml(message, messageIndex, messageIndexById, indexedReadReceipts, state) {
        const msg = message.data;
        if (message.hasPendingWrites && !msg.createdAt && !msg.timestamp) {
            return '<span class="msg-read-state">Wird gesendet …</span>';
        }
        const myUid = state.currentUser?.uid;
        const msgTimestamp = msg.createdAt ?? msg.timestamp ?? null;
        const readersByUid = new Map();
        const addReader = (readerUid, readAt = null, fallbackName = '') => {
            if (!readerUid || readerUid === myUid || readerUid === msg.senderUid) return;
            const user = state.users.find(item => item.id === readerUid);
            const name = user?.name || fallbackName || user?.email || 'Nutzer';
            const existing = readersByUid.get(readerUid);
            if (!existing || (readAt && (!existing.readAt || state.compareTimestamps(readAt, existing.readAt) > 0))) {
                readersByUid.set(readerUid, { name, readAt });
            }
        };
        state.roomReadReceiptsByUid.forEach((receipt, readerUid) => {
            if (!readerUid || readerUid === myUid || readerUid === msg.senderUid) return;
            const isLastRead = receipt.lastReadMessageId === message.id;
            const readMessageIndex = receipt.lastReadMessageId ? (messageIndexById.get(receipt.lastReadMessageId) ?? -1) : -1;
            const comparison = msgTimestamp && receipt.readAt ? state.compareTimestamps(receipt.readAt, msgTimestamp) : null;
            if (isLastRead || (readMessageIndex !== -1 && messageIndex <= readMessageIndex) || (comparison !== null && comparison >= 0)) {
                addReader(readerUid, receipt.readAt, receipt.readerName);
            }
        });
        forEachLaterMessageReader(messageIndex, indexedReadReceipts, (receipt, readerUid) => {
            addReader(readerUid, receipt?.readAt || null, '');
        });

        const readers = Array.from(readersByUid.values());
        if (!readers.length) return '<span class="msg-read-state" title="Gesendet">✓ Gesendet</span>';
        if (state.currentRoom.startsWith('dm_')) {
            const date = readers[0]?.readAt ? state.getMessageDate({ createdAt: readers[0].readAt }) : null;
            const readTime = date ? ` · ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
            return `<span class="msg-read-state read" title="Gelesen${readTime}">✓✓ Gelesen${readTime}</span>`;
        }
        const fullList = readers.map(reader => escapeHtml(reader.name)).join(', ');
        const summary = readers.length <= 2
            ? fullList
            : `${readers.slice(0, 2).map(reader => escapeHtml(reader.name)).join(', ')} +${readers.length - 2}`;
        return `<span class="msg-read-state read" title="Gelesen von ${fullList}">✓✓ Gelesen von ${summary}</span>`;
    }

    function getVoteOptionIndices(poll, voteData) {
        const count = poll?.options?.length || 0;
        if (!voteData) return [];
        if (Array.isArray(voteData.optionIndices)) {
            return Array.from(new Set(voteData.optionIndices.filter(index => Number.isInteger(index) && index >= 0 && index < count)));
        }
        if (Number.isInteger(voteData.optionIndex) && voteData.optionIndex >= 0 && voteData.optionIndex < count) {
            return [voteData.optionIndex];
        }
        return [];
    }

    function buildPollCardElement(poll, state, actions) {
        const votes = state.pollVotesById.get(poll.id) || new Map();
        const ownIndices = getVoteOptionIndices(poll, votes.get(state.currentUser?.uid));
        const anonymous = Boolean(poll.anonymous);
        const allowMultiple = Boolean(poll.allowMultiple);
        const imageUrl = /^https:\/\//i.test(poll.imageUrl || '') ? poll.imageUrl : '';
        const documentPath = `chats/${getChatRoomPathSegment(state.currentRoom)}/polls/${poll.id}`;
        const mediaMarkup = mediaHelpers.renderPrivateMediaAttachment(
            poll.mediaUrl,
            poll.mediaName,
            poll.mediaType,
            String(poll.mediaType || '').startsWith('video/') ? 'chat-poll-video' : 'chat-file-link',
            documentPath
        );
        const totalParticipants = votes.size;
        let totalSelections = 0;
        votes.forEach(vote => { totalSelections += getVoteOptionIndices(poll, vote).length; });
        const date = state.getMessageDate(poll);
        const time = date ? date.toLocaleString('de-DE', {
            day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        }) : '';
        const optionsHtml = (poll.options || []).map((option, index) => {
            const voters = Array.from(votes.values()).filter(vote => getVoteOptionIndices(poll, vote).includes(index));
            const selected = ownIndices.includes(index);
            const names = anonymous ? [] : voters.map(vote => vote.voterName).filter(Boolean);
            const percent = totalParticipants ? Math.round(voters.length / totalParticipants * 100) : 0;
            return `<button class="chat-poll-option${selected ? ' selected' : ''}" type="button" data-option-index="${index}" aria-pressed="${selected}">
                <span style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                    <span>${selected ? '✓ ' : ''}${escapeHtml(option)}</span><strong>${voters.length} (${percent}%)</strong>
                </span>
                <span class="chat-poll-bar-track"><span class="chat-poll-bar-fill" style="width:${percent}%;"></span></span>
                ${names.length ? `<div class="chat-poll-voters">${names.map(escapeHtml).join(', ')}</div>` : ''}
            </button>`;
        }).join('');
        const countSummary = allowMultiple
            ? `${totalParticipants} ${totalParticipants === 1 ? 'Person' : 'Personen'} · ${totalSelections} ${totalSelections === 1 ? 'Stimme' : 'Stimmen'}`
            : `${totalParticipants} ${totalParticipants === 1 ? 'Stimme' : 'Stimmen'}`;
        const hint = ownIndices.length
            ? (allowMultiple ? 'Klicke zum Hinzufügen oder Entfernen' : 'Klicke erneut auf deine Wahl zum Zurückziehen')
            : 'Klicke auf eine Option zum Abstimmen';
        const card = document.createElement('section');
        card.className = 'chat-poll-card';
        card.innerHTML = `
            <div class="chat-poll-header">
                <span>Umfrage von <strong>${escapeHtml(poll.createdByName || 'Nutzer')}</strong></span>
                <div class="chat-poll-header-actions">${time ? `<time class="msg-time" datetime="${date.toISOString()}">${time}</time>` : ''}</div>
            </div>
            ${anonymous ? '<div class="chat-poll-badges"><span class="chat-poll-badge">Anonym</span></div>' : ''}
            ${allowMultiple ? '<div class="chat-poll-badges"><span class="chat-poll-badge">Mehrfachauswahl</span></div>' : ''}
            <strong class="chat-poll-question">${escapeHtml(poll.question)}</strong>
            ${imageUrl ? `<a ${mediaHelpers.isPrivateImageUrl(imageUrl) ? 'data-private-image-link' : `href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"`}><img class="chat-poll-image" ${mediaHelpers.imageSourceAttribute(imageUrl, documentPath)} alt="Bild zur Umfrage" loading="lazy"></a>` : ''}
            ${mediaMarkup}${optionsHtml}
            <div class="chat-poll-footer">
                <span>${countSummary} · ${hint}</span>
                ${ownIndices.length ? '<button class="small-btn btn-secondary chat-poll-withdraw-btn" type="button">Stimme zurückziehen</button>' : ''}
            </div>`;
        if (state.profile?.role === 'admin' && !poll.hasPendingWrites) {
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'chat-poll-delete-btn';
            deleteButton.title = 'Abstimmung löschen (Admin)';
            deleteButton.setAttribute('aria-label', 'Abstimmung löschen');
            deleteButton.textContent = '×';
            deleteButton.addEventListener('click', event => {
                event.stopPropagation();
                actions.deletePoll(poll.id);
            });
            card.querySelector('.chat-poll-header-actions')?.appendChild(deleteButton);
        }
        card.querySelectorAll('[data-option-index]').forEach(button => {
            button.addEventListener('click', () => actions.voteInPoll(poll, Number(button.dataset.optionIndex)));
        });
        card.querySelector('.chat-poll-withdraw-btn')?.addEventListener('click', () => actions.withdrawPollVote(poll));
        return card;
    }

    function renderTimeline(state, actions) {
        if (!messagesContainer) return;
        const previousScrollTop = messagesContainer.scrollTop;
        const nearBottom = messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight < 80;
        if (!state.hasLoadedMessages && !state.polls.length) {
            messagesContainer.innerHTML = '<p class="chat-timeline-state" role="status">Nachrichten werden geladen …</p>';
            updateScrollButton();
            return;
        }

        const messageIndexById = new Map(state.messages.map((message, index) => [message.id, index]));
        const readIndex = indexReadReceiptsByMessageIndex(messageIndexById, state.messageReadByReaders);
        const timeline = [
            ...state.messages.map((message, index) => ({
                kind: 'message',
                time: state.getSortableTime(message.data, message.hasPendingWrites),
                message,
                index
            })),
            ...state.polls.map(poll => ({ kind: 'poll', time: state.getSortableTime(poll, poll.hasPendingWrites), poll }))
        ].sort((a, b) => a.time - b.time);
        const fragment = document.createDocumentFragment();
        if (!timeline.length) {
            const empty = document.createElement('p');
            empty.className = 'chat-timeline-state';
            empty.setAttribute('role', 'status');
            empty.textContent = 'Noch keine Nachrichten in diesem Kanal.';
            fragment.appendChild(empty);
        }
        timeline.forEach(entry => {
            if (entry.kind === 'poll') {
                fragment.appendChild(buildPollCardElement(entry.poll, state, actions));
                return;
            }
            const { message, index } = entry;
            const msg = message.data;
            const isMine = Boolean(state.currentUser && (
                (msg.senderUid && msg.senderUid === state.currentUser.uid) ||
                (msg.senderEmail && msg.senderEmail === state.currentUser.email)
            ));
            const sender = isMine
                ? state.profile
                : state.users.find(user => (msg.senderUid && user.id === msg.senderUid) ||
                    (msg.senderEmail && typeof user.email === 'string' && user.email.toLowerCase() === msg.senderEmail.toLowerCase()))
                    || { name: msg.senderName || msg.senderEmail, email: msg.senderEmail };
            const profileUid = isMine ? '' : getChatProfileUid(msg, state.users);
            const senderName = sender?.name || msg.senderName || 'Unbenannt';
            const row = document.createElement('div');
            row.className = `message-row ${isMine ? 'mine' : ''}`;
            row.dataset.messageId = message.id;
            const bubble = document.createElement('div');
            bubble.className = `message-bubble ${isMine ? 'my-message' : 'other-message'}`;
            const date = state.getMessageDate(msg);
            const time = date ? date.toLocaleString('de-DE', {
                day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
            }) : '';
            const imageUrl = /^https:\/\//i.test(msg.imageUrl || '') ? msg.imageUrl : '';
            const isGif = isTrustedChatGifUrl(imageUrl);
            const isVoiceMessage = msg.messageType === 'voice';
            const voiceDuration = Math.max(0, Math.floor(Number(msg.voiceDurationSeconds) || 0));
            const voiceDurationLabel = `${String(Math.floor(voiceDuration / 60)).padStart(2, '0')}:${String(voiceDuration % 60).padStart(2, '0')}`;
            const documentPath = `chats/${getChatRoomPathSegment(state.currentRoom)}/messages/${message.id}`;
            const mediaMarkup = mediaHelpers.renderPrivateMediaAttachment(
                msg.mediaUrl,
                msg.mediaName,
                msg.mediaType,
                isVoiceMessage ? 'chat-voice-message' : String(msg.mediaType || '').startsWith('video/') ? 'chat-video' : msg.mediaType === 'image/gif' ? 'chat-gif' : 'chat-file-link',
                documentPath
            );
            const stickerClass = isChatStickerEmoji(msg.text) ? 'message-text chat-sticker-message' : 'message-text';
            const senderTags = sender?.tags?.length ? renderTagsHtml(sender.tags, 3) : '';
            const readState = isMine
                ? getMessageReadStateHtml(message, index, messageIndexById, readIndex, state)
                : '';
            bubble.innerHTML = `
                ${!isMine ? `<div class="msg-sender" style="display:flex; flex-direction:column; gap:2px; margin-bottom:4px;">
                    ${profileUid ? `<button type="button" class="chat-profile-link" data-chat-profile-uid="${escapeHtml(profileUid)}" aria-label="Profil von ${escapeHtml(senderName)} öffnen"><strong>${escapeHtml(senderName)}</strong></button>` : `<strong>${escapeHtml(senderName)}</strong>`}
                    ${sender?.email || msg.senderEmail ? `<span style="font-size:.72rem; color:var(--text-muted); font-weight:normal;">${escapeHtml(sender?.email || msg.senderEmail)}</span>` : ''}${senderTags}</div>` : ''}
                ${msg.replyToMessageId ? `<button type="button" class="message-reply-quote" data-chat-reply-target="${escapeHtml(msg.replyToMessageId)}"><strong>${escapeHtml(msg.replyToSenderName || 'Nachricht')}</strong><span>${escapeHtml(msg.replyToText || 'Nachricht')}</span></button>` : ''}
                ${msg.text ? `<div class="${stickerClass}">${escapeHtml(msg.text)}</div>` : ''}
                ${imageUrl ? `<a ${mediaHelpers.isPrivateImageUrl(imageUrl) ? 'data-private-image-link' : `href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"`}><img class="${isGif ? 'chat-gif' : 'chat-image'}" ${mediaHelpers.imageSourceAttribute(imageUrl, documentPath)} alt="${escapeHtml(isGif ? msg.mediaName || 'GIF' : 'Geteiltes Bild')}" loading="lazy"${isGif ? ' referrerpolicy="no-referrer"' : ''}></a>` : ''}
                ${isVoiceMessage ? `<span class="chat-voice-message-label">Sprachnachricht · ${voiceDurationLabel}</span><span class="chat-voice-message-status" aria-live="polite"></span>` : ''}
                ${mediaMarkup}
                <div class="msg-footer">${time ? `<time class="msg-time" datetime="${date.toISOString()}">${time}</time>` : ''}${message.hasPendingWrites ? '<span class="msg-pending-status" title="Wartet auf Synchronisierung" aria-label="Wartet auf Synchronisierung">◷</span>' : readState}</div>`;
            bubble.querySelector('.message-reply-quote')?.addEventListener('click', () => actions.scrollToMessage(msg.replyToMessageId));
            const avatar = document.createElement(profileUid ? 'button' : 'div');
            avatar.className = `message-avatar${profileUid ? ' chat-profile-avatar-button' : ''}`;
            if (profileUid) {
                avatar.type = 'button';
                avatar.dataset.chatProfileUid = profileUid;
                avatar.setAttribute('aria-label', `Profil von ${senderName} öffnen`);
            }
            avatar.innerHTML = getAvatarMarkup(sender);
            const content = document.createElement('div');
            content.className = 'message-content-col';
            const bubbleWrap = document.createElement('div');
            bubbleWrap.className = 'message-bubble-wrap';
            bubbleWrap.appendChild(bubble);

            if (!message.hasPendingWrites) {
                const replyButton = document.createElement('button');
                replyButton.type = 'button';
                replyButton.className = 'msg-reply-btn';
                replyButton.title = 'Auf Nachricht antworten';
                replyButton.setAttribute('aria-label', 'Auf Nachricht antworten');
                replyButton.textContent = '↩';
                replyButton.addEventListener('click', event => {
                    event.stopPropagation();
                    actions.replyToMessage(message);
                });
                bubbleWrap.appendChild(replyButton);
                const reactButton = document.createElement('button');
                reactButton.type = 'button';
                reactButton.className = `msg-react-btn${state.openReactionPickerMessageId === message.id ? ' active' : ''}`;
                reactButton.title = 'Auf Nachricht reagieren';
                reactButton.setAttribute('aria-label', 'Auf Nachricht reagieren');
                reactButton.textContent = '☺';
                reactButton.addEventListener('click', event => {
                    event.stopPropagation();
                    actions.toggleReactionPicker(message.id);
                });
                bubbleWrap.appendChild(reactButton);
                if (state.profile?.role === 'admin') {
                    const deleteButton = document.createElement('button');
                    deleteButton.type = 'button';
                    deleteButton.className = 'msg-delete-btn';
                    deleteButton.title = 'Nachricht löschen (Admin)';
                    deleteButton.setAttribute('aria-label', 'Nachricht löschen');
                    deleteButton.textContent = '×';
                    deleteButton.addEventListener('click', event => {
                        event.stopPropagation();
                        actions.deleteMessage(message.id);
                    });
                    bubbleWrap.appendChild(deleteButton);
                }
            }
            content.appendChild(bubbleWrap);

            const reactions = state.messageReactions.get(message.id);
            const myEmojis = new Set(reactions?.get(state.currentUser?.uid)?.emojis || []);
            if (reactions?.size) {
                const counts = new Map();
                reactions.forEach((reaction, uid) => {
                    const user = state.users.find(item => item.id === uid);
                    const name = user?.name || reaction?.userName || user?.email || 'Nutzer';
                    (reaction?.emojis || []).forEach(emoji => {
                        if (!counts.has(emoji)) counts.set(emoji, []);
                        counts.get(emoji).push(name);
                    });
                });
                if (counts.size) {
                    const bar = document.createElement('div');
                    bar.className = 'msg-reactions';
                    counts.forEach((names, emoji) => {
                        const pill = document.createElement('button');
                        pill.type = 'button';
                        pill.className = `msg-reaction-pill${myEmojis.has(emoji) ? ' reacted' : ''}`;
                        pill.title = names.join(', ');
                        pill.innerHTML = `<span>${escapeHtml(emoji)}</span><span>${names.length}</span>`;
                        pill.addEventListener('click', () => actions.toggleReaction(message.id, emoji));
                        bar.appendChild(pill);
                    });
                    content.appendChild(bar);
                }
            }
            if (state.openReactionPickerMessageId === message.id) {
                const picker = document.createElement('div');
                picker.className = 'msg-reaction-picker';
                ['👍', '❤️', '😂', '😮', '😢', '🔥', '🎉', '👏'].forEach(emoji => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = `msg-reaction-emoji-btn${myEmojis.has(emoji) ? ' reacted' : ''}`;
                    button.textContent = emoji;
                    button.addEventListener('click', event => {
                        event.stopPropagation();
                        actions.toggleReaction(message.id, emoji);
                    });
                    picker.appendChild(button);
                });
                content.appendChild(picker);
            }
            if (isMine) row.append(content, avatar);
            else row.append(avatar, content);
            fragment.appendChild(row);
        });

        messagesContainer.replaceChildren(fragment);
        if (state.messages.length) actions.messagesRendered(state.messages[state.messages.length - 1]);
        if (state.hasOlderMessages || state.loadingOlderMessages) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn-secondary chat-load-older-button';
            button.textContent = state.loadingOlderMessages ? 'Ältere Nachrichten werden geladen …' : 'Ältere Nachrichten laden';
            button.disabled = state.loadingOlderMessages;
            button.addEventListener('click', actions.loadOlderMessages);
            messagesContainer.prepend(button);
        }
        if (nearBottom || timeline.length <= 20) messagesContainer.scrollTop = messagesContainer.scrollHeight;
        else messagesContainer.scrollTop = previousScrollTop;
        updateScrollButton();
    }

    function renderPresence({ users, profile, currentUser, currentRoom, presence, typingUserIds }) {
        const status = root.querySelector('#chat-presence-status');
        const typing = root.querySelector('#chat-typing-status');
        const banner = root.querySelector('#chat-typing-banner');
        const participants = currentRoom === 'global'
            ? users
            : currentRoom.startsWith('tag_')
                ? users.filter(user => user.role === 'admin' || (user.tags || []).includes(currentRoom.slice(4)))
                : users.filter(user => user.id === currentUser?.uid || `dm_${[currentUser?.email, user.email].sort().join('_')}` === currentRoom);
        const presenceByUid = presence.getPresenceMap();
        const onlineCount = participants.filter(user => presenceByUid.get(user.id)?.isOnline).length;
        const other = currentRoom.startsWith('dm_') ? participants.find(user => user.id !== currentUser?.uid) : null;
        const connectionState = presence.getConnectionState?.();
        if (status) status.textContent = other
            ? presence.getPresenceLabel(other.id)
            : connectionState && connectionState !== 'online'
                ? connectionState === 'error' || connectionState === 'disconnected'
                    ? 'Online-Status nicht verfügbar'
                    : 'Online-Status wird verbunden …'
                : `${onlineCount} ${onlineCount === 1 ? 'Person online' : 'Personen online'}`;
        const names = Array.from(typingUserIds).map(uid => {
            const user = users.find(item => item.id === uid);
            return user?.name || user?.email || 'Jemand';
        });
        const text = names.length ? `${names.join(', ')} ${names.length === 1 ? 'tippt' : 'tippen'} gerade …` : '';
        if (typing) typing.textContent = text;
        if (banner) {
            banner.innerHTML = text
                ? `<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span><span>${escapeHtml(text)}</span>`
                : '';
            banner.classList.toggle('hidden', !text);
        }
        const roomList = root.querySelector('#chat-rooms-list');
        roomList?.querySelectorAll('[data-presence-uid]').forEach(item => {
            const uid = item.dataset.presenceUid;
            const state = getPresenceIndicatorState(presence, uid, presenceByUid);
            const dot = item.querySelector('.presence-dot');
            dot?.classList.remove('online', 'offline', 'unknown', 'unavailable');
            dot?.classList.add(state);
            const subtitle = item.querySelector('.room-sub');
            if (subtitle) subtitle.textContent = presence.getPresenceLabel(uid);
        });
    }

    function renderReplyPreview(reply) {
        const container = root.querySelector('#chat-reply-preview');
        const sender = root.querySelector('#chat-reply-preview-sender');
        const text = root.querySelector('#chat-reply-preview-text');
        if (!container || !sender || !text) return;
        container.classList.toggle('hidden', !reply);
        sender.textContent = reply ? `Antwort an ${reply.senderName}` : '';
        text.textContent = reply?.preview || '';
    }

    function renderGroupSettings({ tagName, tag, users, profile, onToggle, onDelete }) {
        const container = root.querySelector('#group-settings-content');
        if (!container || profile?.role !== 'admin') return;
        const members = users.map(user => {
            const checked = Boolean(user.tags?.includes(tagName));
            return `<label style="display:block; margin-bottom:4px; font-weight:normal; font-size:0.85rem;">
                <input type="checkbox" data-chat-tag-user="${escapeHtml(user.id)}" ${checked ? 'checked' : ''}> ${escapeHtml(user.name || user.email)} (${escapeHtml(user.email || '')})
            </label>`;
        }).join('');
        container.innerHTML = `<div style="font-size:0.85rem; margin-bottom:12px;"><strong>Mitglieder der Gruppe "${escapeHtml(tagName)}" verwalten:</strong><div style="max-height:120px; overflow-y:auto; border:1px solid var(--border); padding:6px; border-radius:6px; background:var(--background); margin-top:6px;">${members}</div></div>${tag ? `<div style="border-top:1px solid var(--border); padding-top:8px; display:flex; justify-content:flex-end;"><button class="small-btn delete-btn" data-chat-delete-tag="${escapeHtml(tag.id)}">Diese Gruppe / Kanal komplett löschen</button></div>` : ''}`;
        container.querySelectorAll('[data-chat-tag-user]').forEach(input => {
            input.addEventListener('change', () => onToggle(input.dataset.chatTagUser, tagName, input.checked));
        });
        container.querySelector('[data-chat-delete-tag]')?.addEventListener('click', () => onDelete(tag.id, tagName));
    }

    function setStatus(message = '') {
        const status = root.querySelector('#chat-input-status');
        if (status) status.textContent = message;
    }

    function showOverview() {
        root.querySelector('#chat-container')?.classList.add('chat-overview-open');
        messagesContainer?.replaceChildren();
        if (messagesContainer) messagesContainer.scrollTop = 0;
    }

    function updateScrollButton() {
        const button = root.querySelector('#chat-scroll-to-bottom');
        if (!messagesContainer || !button) return;
        const distance = messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight;
        button.classList.toggle('hidden', distance < 120 || messagesContainer.scrollHeight <= messagesContainer.clientHeight);
    }

    return {
        renderGroupSettings,
        renderPresence,
        renderReplyPreview,
        renderRooms,
        renderTimeline,
        showOverview,
        setStatus,
        updateScrollButton
    };
}