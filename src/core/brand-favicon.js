export function setBrandFavicon(documentRef, design) {
    if (!documentRef || !design?.src) return false;

    const iconLinks = Array.from(documentRef.querySelectorAll('link[rel~="icon"]'));
    let svgIcon = iconLinks.find(link => link.type === 'image/svg+xml');
    if (!svgIcon) {
        svgIcon = documentRef.createElement('link');
        documentRef.head.append(svgIcon);
    }

    iconLinks.forEach(link => {
        if (link !== svgIcon) link.rel = 'alternate';
    });

    const iconUrl = design.src.startsWith('data:image/svg+xml')
        ? design.src
        : (() => {
            const url = new URL(design.src, documentRef.baseURI);
            url.searchParams.set('design', design.id || 'cabin');
            return url.href;
        })();
    svgIcon.rel = 'icon';
    svgIcon.type = 'image/svg+xml';
    svgIcon.sizes = 'any';
    svgIcon.href = iconUrl;
    return true;
}