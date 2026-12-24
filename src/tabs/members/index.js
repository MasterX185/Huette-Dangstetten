import { createLegacyTab } from "../legacy-tab.js";
export { selectMemberDirectoryEntries } from "./services/member-directory-service.js";
export { renderMemberDirectory } from "./ui/member-directory-view.js";

export const { render } = createLegacyTab("members");