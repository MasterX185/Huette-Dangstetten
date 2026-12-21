import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const privateImagesSource = await readFile(new URL("../../private-images.js", import.meta.url), "utf8");
const privateImages = await import(`data:text/javascript;base64,${Buffer.from(privateImagesSource).toString("base64")}`);
const {
    IMAGE_WORKER_BASE_URL,
    imageSourceAttribute,
    isPrivateImageUrl,
    isPrivateMediaUrl,
    mediaSourceAttribute
} = privateImages;

test("frontend recognizes private image categories stored through the Worker", () => {
    assert.equal(isPrivateImageUrl(`${IMAGE_WORKER_BASE_URL}/photo/voucher/coupon-1.webp`), true);
    assert.equal(isPrivateImageUrl(`${IMAGE_WORKER_BASE_URL}/photo/static/logo.png`), true);
    assert.equal(isPrivateImageUrl(`${IMAGE_WORKER_BASE_URL}/photo/blog/image-1.jpg`), true);
    assert.match(imageSourceAttribute(`${IMAGE_WORKER_BASE_URL}/photo/chat/image.jpg`, "chats/global/messages/m1"), /data-private-image-context="chats\/global\/messages\/m1"/);
});

test("frontend recognizes private media categories without accepting external origins", () => {
    const id = "a7e70944-2e96-4360-b177-bbdcff441e67";
    for (const category of ["profile", "blog", "chat", "album", "event", "video", "voucher", "static"]) {
        assert.equal(isPrivateMediaUrl(`${IMAGE_WORKER_BASE_URL}/media/${category}/${id}`), true);
    }
    assert.equal(isPrivateMediaUrl(`https://attacker.example/media/chat/${id}`), false);
    assert.equal(isPrivateMediaUrl(`${IMAGE_WORKER_BASE_URL}/media/unknown/${id}`), false);
    assert.match(mediaSourceAttribute(`${IMAGE_WORKER_BASE_URL}/media/chat/${id}`, "chats/global/messages/m1"), /data-private-media-context="chats\/global\/messages\/m1"/);
});