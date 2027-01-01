let activeSelect = null;
let activeTrigger = null;
let selectMenuDialog = null;
let selectMenuTitle = null;
let selectMenuSearch = null;
let selectMenuList = null;
let selectMenuEmpty = null;
let nextSelectId = 0;

function ensureSelectMenuDialog() {
    if (selectMenuDialog) return;

    selectMenuDialog = document.createElement('dialog');
    selectMenuDialog.className = 'portal-select-dialog';
    selectMenuDialog.setAttribute('aria-labelledby', 'portal-select-title');
    selectMenuDialog.innerHTML = `
        <div class="portal-select-card">
            <header class="portal-select-header">
                <div><span class="portal-select-eyebrow">HÜTTENPORTAL · AUSWAHL</span><h2 id="portal-select-title"></h2></div>
                <button class="portal-select-close" type="button" aria-label="Auswahl schließen">×</button>
            </header>
            <label class="portal-select-search-label" for="portal-select-search">Auswahl suchen</label>
            <input id="portal-select-search" class="portal-select-search" type="search" autocomplete="off" placeholder="Begriff eingeben …">
            <div class="portal-select-list" role="listbox" aria-labelledby="portal-select-title"></div>
            <p class="portal-select-empty" role="status" hidden>Keine passende Auswahl gefunden.</p>
        </div>`;
    document.body.append(selectMenuDialog);
    selectMenuTitle = selectMenuDialog.querySelector('#portal-select-title');
    selectMenuSearch = selectMenuDialog.querySelector('#portal-select-search');
    selectMenuList = selectMenuDialog.querySelector('.portal-select-list');
    selectMenuEmpty = selectMenuDialog.querySelector('.portal-select-empty');

    selectMenuDialog.querySelector('.portal-select-close').addEventListener('click', () => selectMenuDialog.close());
    selectMenuDialog.addEventListener('click', event => {
        if (event.target === selectMenuDialog) selectMenuDialog.close();
    });
    selectMenuDialog.addEventListener('close', () => {
        const trigger = activeTrigger;
        activeSelect = null;
        activeTrigger = null;
        trigger?.setAttribute('aria-expanded', 'false');
        trigger?.focus({ preventScroll: true });
    });
    selectMenuSearch.addEventListener('input', filterSelectMenuOptions);
    selectMenuList.addEventListener('click', event => {
        const optionButton = event.target.closest('[data-select-value]');
        if (!optionButton || !activeSelect || optionButton.disabled) return;
        activeSelect.value = optionButton.dataset.selectValue;
        activeSelect.dispatchEvent(new Event('input', { bubbles: true }));
        activeSelect.dispatchEvent(new Event('change', { bubbles: true }));
        selectMenuDialog.close();
    });
    selectMenuList.addEventListener('keydown', event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const options = [...selectMenuList.querySelectorAll('[data-select-value]:not(:disabled):not([hidden])')];
        if (!options.length) return;
        event.preventDefault();
        const currentIndex = options.indexOf(document.activeElement);
        const nextIndex = event.key === 'Home' ? 0
            : event.key === 'End' ? options.length - 1
                : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        options[nextIndex].focus();
    });
}

function filterSelectMenuOptions() {
    const query = selectMenuSearch.value.trim().toLocaleLowerCase('de-DE');
    let visibleCount = 0;
    selectMenuList.querySelectorAll('[data-select-value]').forEach(button => {
        const matches = button.dataset.searchText.includes(query);
        button.hidden = !matches;
        if (matches) visibleCount += 1;
    });
    selectMenuList.querySelectorAll('.portal-select-group-label').forEach(label => {
        const group = label.dataset.group;
        label.hidden = ![...selectMenuList.querySelectorAll('[data-select-group]')]
            .some(button => button.dataset.selectGroup === group && !button.hidden);
    });
    selectMenuEmpty.hidden = visibleCount > 0;
}

function syncSelectTrigger(select, trigger) {
    const selectedOption = select.selectedOptions[0];
    const label = trigger.querySelector('.portal-select-current');
    if (label) label.textContent = selectedOption?.label || selectedOption?.textContent || 'Auswählen';
    trigger.disabled = select.disabled;
    trigger.setAttribute('aria-expanded', String(Boolean(selectMenuDialog?.open && activeSelect === select)));
    trigger.setAttribute('aria-disabled', String(select.disabled));
    if (activeSelect === select && selectMenuDialog?.open) renderSelectOptions(select);
}

function renderSelectOptions(select) {
    selectMenuList.replaceChildren();
    let activeGroup = '';
    [...select.options].forEach(option => {
        if (option.hidden) return;
        const group = option.parentElement?.tagName === 'OPTGROUP' ? option.parentElement.label : '';
        if (group && group !== activeGroup) {
            const heading = document.createElement('span');
            heading.className = 'portal-select-group-label';
            heading.dataset.group = group;
            heading.textContent = group;
            selectMenuList.append(heading);
        }
        activeGroup = group;

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'portal-select-option';
        button.dataset.selectValue = option.value;
        button.dataset.searchText = `${group} ${option.label || option.textContent}`.toLocaleLowerCase('de-DE');
        if (group) button.dataset.selectGroup = group;
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', String(option.selected));
        button.disabled = option.disabled || option.parentElement?.disabled === true;
        const copy = document.createElement('span');
        copy.textContent = option.label || option.textContent || 'Auswählen';
        button.append(copy);
        if (option.selected) {
            const checkmark = document.createElement('span');
            checkmark.className = 'portal-select-checkmark';
            checkmark.setAttribute('aria-hidden', 'true');
            checkmark.textContent = '✓';
            button.append(checkmark);
        }
        selectMenuList.append(button);
    });
    const hasSearch = select.options.length > 8;
    selectMenuSearch.hidden = !hasSearch;
    selectMenuDialog.querySelector('.portal-select-search-label').hidden = !hasSearch;
    selectMenuSearch.value = '';
    filterSelectMenuOptions();
}

function openSelectMenu(select, trigger) {
    if (select.disabled) return;
    ensureSelectMenuDialog();
    activeSelect = select;
    activeTrigger = trigger;
    selectMenuTitle.textContent = select.dataset.selectTitle || trigger.getAttribute('aria-label') || 'Auswahl treffen';
    trigger.setAttribute('aria-expanded', 'true');
    renderSelectOptions(select);
    selectMenuDialog.showModal();
    if (!selectMenuSearch.hidden) selectMenuSearch.focus({ preventScroll: true });
    else selectMenuList.querySelector('[aria-selected="true"]:not(:disabled)')?.focus({ preventScroll: true });
}

function getSelectLabel(select) {
    const labels = [...(select.labels || [])];
    const text = labels.map(label => {
        const clone = label.cloneNode(true);
        clone.querySelectorAll('select, button').forEach(element => element.remove());
        return clone.textContent.trim().replace(/\s+/g, ' ');
    }).filter(Boolean).join(' · ');
    return select.getAttribute('aria-label') || text || 'Auswahl treffen';
}

function observeSelectValue(select, refresh) {
    for (const property of ['value', 'selectedIndex']) {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, property);
        if (!descriptor?.get || !descriptor?.set) continue;
        try {
            Object.defineProperty(select, property, {
                configurable: true,
                get() { return descriptor.get.call(this); },
                set(value) {
                    descriptor.set.call(this, value);
                    queueMicrotask(refresh);
                }
            });
        } catch {
            // Some embedded WebViews do not allow per-element accessors.
        }
    }
}

function enhanceSelect(select) {
    if (select.dataset.customSelectReady || select.multiple || select.size > 1 ||
        select.matches('.profile-avatar-option-select, [data-native-select], [data-custom-select="false"], [aria-hidden="true"]')) return;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'portal-select-trigger';
    trigger.id = `portal-select-trigger-${++nextSelectId}`;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-label', getSelectLabel(select));
    trigger.innerHTML = '<span class="portal-select-current"></span><span class="portal-select-chevron" aria-hidden="true">⌄</span>';
    trigger.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        openSelectMenu(select, trigger);
    });

    select.dataset.customSelectReady = 'true';
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.classList.add('portal-select-source');
    const labels = [...(select.labels || [])];
    const wrappingLabel = select.closest('label');
    if (wrappingLabel?.contains(select)) {
        wrappingLabel.insertAdjacentElement('afterend', select);
        wrappingLabel.append(trigger);
    } else {
        select.insertAdjacentElement('afterend', trigger);
    }
    labels.forEach(label => { label.htmlFor = trigger.id; });

    const refresh = () => syncSelectTrigger(select, trigger);
    select.addEventListener('change', () => {
        trigger.removeAttribute('aria-invalid');
        refresh();
    });
    select.addEventListener('input', refresh);
    select.addEventListener('invalid', event => {
        event.preventDefault();
        trigger.setAttribute('aria-invalid', 'true');
        openSelectMenu(select, trigger);
    });
    observeSelectValue(select, refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(select, { subtree: true, childList: true, attributes: true, characterData: true });
    refresh();
}

export function initializeCustomSelectMenus(root = document) {
    const enhanceWithin = element => {
        if (element instanceof HTMLSelectElement) enhanceSelect(element);
        element.querySelectorAll?.('select').forEach(enhanceSelect);
    };

    enhanceWithin(root);
    const observer = new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(node => {
            if (node instanceof Element) enhanceWithin(node);
        }));
    });
    observer.observe(root === document ? document.body : root, { childList: true, subtree: true });
    return observer;
}