export const ADMIN_OFFLINE_COLLECTIONS = Object.freeze([
    "users",
    "invitations",
    "hutTasks",
    "cashGuests",
    "drinkEntries",
    "drinks",
    "drinkIngredients",
    "flatRates",
    "amazonShoppingItems",
    "achievements",
    "userAchievements",
    "achievementVouchers",
    "beverageAuditLogs"
]);

export const ADMIN_OFFLINE_DOCUMENTS = Object.freeze([
    Object.freeze({ collection: "adminPanelConfig", id: "shoppingBudget" }),
    Object.freeze({ collection: "announcements", id: "current" })
]);

export async function warmAdminOfflineCache({
    uid,
    isCurrentUser,
    loadCollection,
    loadDocument,
    loadTaskCompletions,
    onError = () => {}
}) {
    if (!uid || typeof isCurrentUser !== "function" || typeof loadCollection !== "function" ||
        typeof loadDocument !== "function") return false;

    const taskIds = new Set();
    for (let index = 0; index < ADMIN_OFFLINE_COLLECTIONS.length; index += 4) {
        if (!isCurrentUser(uid)) return false;
        const names = ADMIN_OFFLINE_COLLECTIONS.slice(index, index + 4);
        await Promise.all(names.map(async name => {
            try {
                const snapshot = await loadCollection(name);
                if (name === "hutTasks" && Array.isArray(snapshot?.docs)) {
                    snapshot.docs.forEach(task => task?.id && taskIds.add(task.id));
                }
            } catch (error) {
                if (isCurrentUser(uid)) onError(name, error);
            }
        }));
    }

    if (typeof loadTaskCompletions === "function") {
        const taskIdList = [...taskIds];
        for (let index = 0; index < taskIdList.length; index += 5) {
            if (!isCurrentUser(uid)) return false;
            await Promise.all(taskIdList.slice(index, index + 5).map(async taskId => {
                try {
                    await loadTaskCompletions(taskId);
                } catch (error) {
                    if (isCurrentUser(uid)) onError(`hutTasks/${taskId}/completions`, error);
                }
            }));
        }
    }

    if (!isCurrentUser(uid)) return false;
    await Promise.all(ADMIN_OFFLINE_DOCUMENTS.map(async target => {
        try {
            await loadDocument(target.collection, target.id);
        } catch (error) {
            if (isCurrentUser(uid)) onError(`${target.collection}/${target.id}`, error);
        }
    }));
    return isCurrentUser(uid);
}