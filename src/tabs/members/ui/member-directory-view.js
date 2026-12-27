import { selectMemberDirectoryEntries } from '../services/member-directory-service.js';
import { renderSocialLinksMarkup } from '../../../shared/social-links.js';
import { initializeSocialLinkIcons } from '../../../shared/social-profile-images.mjs';
import { auth } from '../../../core/firebase.js';

export function renderMemberDirectory(container, {
    members = [],
    tags = [],
    awards = [],
    drinkEntries = [],
    searchTerm = '',
    renderAvatar,
    escapeHtml
} = {}) {
    if (!container) return;
    const visibleMembers = selectMemberDirectoryEntries(members, tags, awards, drinkEntries, searchTerm);
    container.innerHTML = visibleMembers.length
        ? visibleMembers.map(({ user, name, tags: userTags, drinkCount, earnedCount }) => `
            <article class="user-directory-entry">
                <button type="button" class="user-directory-card" data-user-profile="${escapeHtml(user.id)}">
                    ${renderAvatar(user)}
                    <span><strong>${escapeHtml(name)}</strong><small>${drinkCount} Getränke · ${earnedCount} Auszeichnungen${userTags.length ? ` · ${escapeHtml(userTags.join(', '))}` : ''}</small></span>
                    <span class="user-directory-chevron" aria-hidden="true">›</span>
                </button>
                ${renderSocialLinksMarkup(user.socialLinks)}
            </article>
        `).join('')
        : '<p class="home-overview-empty" role="status">Keine Nutzer gefunden.</p>';
    initializeSocialLinkIcons(container, { getIdToken: () => auth.currentUser?.getIdToken() });
}