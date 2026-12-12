import assert from "node:assert/strict";
import test from "node:test";
import { classifyVideo, isStars, personalRating, RATING_LIMIT, ratingSubject, ratingSummary, recommendation, storedRatings, withRating, type Rating, type RatingSubject } from "../../../src/core/ratings.ts";
import { videoKey } from "../../../src/core/video-ref.ts";
import { SAMPLE_VIDEO_ID } from "../../helpers/sample-videos.ts";

const hash = (n: number): string => n.toString(16).padStart(64, "0");
const video: RatingSubject = { video: hash(1), channel: hash(11), kind: "course" };
const other: RatingSubject = { video: hash(2), channel: hash(12), kind: "review" };
const liked: Rating = { ...video, stars: 5 };

test("标题只取明确的类型，识别中英文、全角字和繁体中文，不拿相似词猜", () => {
  for (const [title, kind] of [
    ["读懂执行计划：数据库公开课", "course"],
    ["2026 學期第八講", "course"],
    ["深度訪談：一段歷史", "interview"],
    ["How to read faster", "tutorial"],
    ["An introduction to SQL — ＬＥＣＴＵＲＥ 3", "course"],
    ["耳機評測", "review"],
    ["Beginner's guide to making tea", "tutorial"],
    ["A preview of tomorrow", null],
    ["今天谈谈我的选择", null],
    ["", null],
  ] as const) assert.equal(classifyVideo(title), kind, title);
});

test("偏好只返回频道数和可识别类型的影响，混合类型按数量排序，分值和新视频一致", () => {
  const sample: Rating[] = [
    { ...video, video: hash(5), kind: null, stars: 1 },
    { ...other, channel: null, stars: 1 },
    { ...video, video: hash(3), stars: 5 },
    { ...video, video: hash(4), channel: other.channel, stars: 4 },
    liked,
  ];
  const actual = ratingSummary(sample);
  assert.deepEqual(actual, {
    count: 5, channels: 2,
    types: [{ kind: "course", count: 3, adjustment: 0.2 }, { kind: "review", count: 1, adjustment: -0.1 }],
  });
  for (const row of actual.types) {
    const upcoming = personalRating(sample, { video: hash(33), channel: null, kind: row.kind });
    assert.equal(row.adjustment, upcoming.adjustment);
  }
  assert.deepEqual(ratingSummary([]), { count: 0, channels: 0, types: [] });
  assert.deepEqual(ratingSummary([{ ...liked, kind: null }]), { count: 1, channels: 1, types: [] });
});

test("偏好反映改分和撤销，同频道只计一次，正负抵消时不夸大影响", () => {
  const initial = [liked, { ...liked, video: hash(8), stars: 1 as const }];
  assert.deepEqual(ratingSummary(initial), { count: 2, channels: 1, types: [{ kind: "course", count: 2, adjustment: 0 }] });
  assert.equal(ratingSummary(withRating(initial, video, 1)).types[0]?.adjustment, -0.2);
  assert.equal(ratingSummary(withRating(initial, video, null)).types[0]?.adjustment, -0.1);
});

test("只保留视频和频道的摘要值，同一编号在不同站不相认，分 P 分开记", async () => {
  const ref = { platform: "bilibili", videoId: SAMPLE_VIDEO_ID } as const;
  const first = await ratingSubject(videoKey(ref), "bilibili:123456", "course");
  const second = await ratingSubject(videoKey({ ...ref, segment: 2 }), "bilibili:123456", "course");
  const third = await ratingSubject(videoKey({ platform: "youtube", videoId: ref.videoId }), "youtube:123456", null);
  assert.notEqual(first.video, second.video);
  assert.equal(first.channel, second.channel);
  assert.notEqual(first.video, third.video);
  assert.notEqual(first.channel, third.channel);
  assert.equal(JSON.stringify(first).includes(SAMPLE_VIDEO_ID), false);
  assert.doesNotMatch(JSON.stringify(first), /bilibili/);
  assert.deepEqual(first, await ratingSubject(videoKey(ref), "bilibili:123456", "course"));
});

test("只接受一至五星，旧值或损坏记录不能增加权重，也不会把多余字段写回", () => {
  for (const stars of [0, 6, "5", null, NaN, true, 3.5]) assert.equal(isStars(stars), false);
  assert.deepEqual(storedRatings({}), []);
  assert.deepEqual(storedRatings([null, { ...other, stars: 1, kind: "__proto__" }, { ...liked, video: "not-a-hash" }, { ...other, stars: 7 }, { ...liked, title: "不要保留" }, { ...liked, stars: 1 }]), [liked]);
  const entries = Array.from({ length: RATING_LIMIT + 1 }, (_, n) => ({ ...liked, video: hash(n + 1) }));
  assert.equal(storedRatings(entries).length, RATING_LIMIT);
  const latest = withRating(entries.slice(0, RATING_LIMIT), { ...video, video: hash(0) }, 1);
  assert.equal(latest.length, RATING_LIMIT);
  assert.equal(latest[0]?.video, hash(0));
  assert.ok(!latest.some((item) => item.video === hash(RATING_LIMIT)));
});

test("改分替换同一份，撤销即消除影响。推荐不把当前视频自己的分算进去", () => {
  const next = { ...video, video: hash(3) };
  const first = withRating([], video, 5);
  assert.deepEqual(personalRating(first, video), { stars: 5, adjustment: 0, channelMatch: false, kindMatch: false });
  assert.equal(personalRating(first, next).adjustment, 0.3);
  const changed = withRating(first, video, 1);
  assert.equal(changed.length, 1);
  assert.equal(personalRating(changed, next).adjustment, -0.3);
  assert.equal(personalRating(withRating(changed, video, null), next).adjustment, 0);
});

test("类型和频道分别起作用，未知项互不匹配，三颗星保持中性，喜恶抵消", () => {
  assert.equal(personalRating([liked], other).adjustment, 0);
  assert.equal(personalRating([liked], { ...other, kind: video.kind }).adjustment, 0.1);
  assert.equal(personalRating([liked], { ...other, channel: video.channel }).adjustment, 0.2);
  assert.equal(personalRating([{ ...liked, channel: null, kind: null }], { ...other, channel: null, kind: null }).adjustment, 0);
  const target = { ...video, video: hash(3) };
  assert.equal(personalRating([{ ...video, stars: 3 }], target).adjustment, 0);
  assert.equal(personalRating([liked, { ...video, video: hash(2), stars: 1 }], target).adjustment, 0);
});

test("多次评分才增加权重，同向修正最多一星，推荐始终在一到五星内。信息不足时不补分", () => {
  const entries = Array.from({ length: 30 }, (_, n) => ({ ...liked, video: hash(n + 2) }));
  const preferred = personalRating(entries, video);
  const avoided = personalRating(entries.map((item) => ({ ...item, stars: 1 })), video);
  assert.equal(preferred.adjustment, 1);
  assert.equal(avoided.adjustment, -1);
  assert.equal(recommendation(3, preferred), 4);
  assert.equal(recommendation(5, preferred), 5);
  assert.equal(recommendation(1, avoided), 1);
  assert.equal(recommendation("信息不足", preferred), null);
  assert.equal(recommendation(undefined, avoided), null);
});
