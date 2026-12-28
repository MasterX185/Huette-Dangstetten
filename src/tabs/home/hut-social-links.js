import { createSocialLinksRepository } from '../../shared/repositories/social-links-repository.js';
import { renderSocialLinksMarkup } from '../../shared/social-links.js';

export function mountHomeHutSocialLinks(container, dependencies) {
    if (!container) return () => {};
    const repository = createSocialLinksRepository(dependencies);
    let active = true;
    container.innerHTML = '<p class="home-overview-empty">Hüttensocials werden geladen …</p>';

    repository.getHutLinks().then(links => {
        if (!active) return;
        const markup = renderSocialLinksMarkup(links, 'profile-social-links');
        container.innerHTML = markup || '<p class="home-overview-empty">Noch keine Hüttensocials hinterlegt.</p>';
    }).catch(() => {
        if (active) container.textContent = 'Hüttensocials konnten nicht geladen werden.';
    });

    return () => {
        active = false;
        container.replaceChildren();
    };
}