// sim/app/story.sim.ts — 스토리 대본의 사실 점검(그림·깃털·종족값). 대사를 고칠 때 앞뒤가 어긋나면 여기서 걸린다.
import { describe, it, expect } from 'vitest';
import { AEGIS_STORY_CHAPTERS } from '../../src/data/storyChapters';
import { dialogueSpriteUrl } from '../../src/utils/storySprite';
import { stageAt } from '../../src/components/story/dialogue';
import { LANGUAGES } from '../../src/i18n/language';
import { StoryProgressService } from '../../src/services/StoryProgressService';

const all = AEGIS_STORY_CHAPTERS.flatMap(c => [...c.openingDialogue, ...(c.crashDialogue ?? []), ...c.endingDialogue].map(l => ({ id: c.id, l })));

describe('스토리 대본', () => {
  it('말하는 사람의 그림은 대사에 적힌 포켓몬이다', () => {
    for (const { id, l } of all) {
      if (l.pokemonId) expect(dialogueSpriteUrl(l), `${id} ${l.speaker.ko}`).toMatch(new RegExp(`/${l.pokemonId}\\.png$`));
      else expect(l.speaker.ko, `${id} 그림 없는 대사`).not.toMatch(/\S/);
    }
  });
  it('6장 끝에 나타나는 사람은 파치리스다', () => {
    const ch6 = AEGIS_STORY_CHAPTERS[5];
    const who = ch6.endingDialogue.filter(l => l.speaker.ko === '???');
    expect(who.length).toBeGreaterThan(0);
    for (const l of who) expect(dialogueSpriteUrl(l)).toMatch(/\/417\.png$/);
  });
  it('세 언어 가운데 빈 대사가 없고, 다른 언어에 한글이 섞이지 않는다', () => {
    const texts = [...all.flatMap(({ l }) => [l.text, l.speaker]), ...AEGIS_STORY_CHAPTERS.flatMap(c => [c.title, c.subtitle, c.location, c.bossName!])];
    for (const x of texts) for (const lang of LANGUAGES) {
      expect(x[lang].trim(), `${lang} ${x.ko}`).toBeTruthy();
      if (lang !== 'ko') expect(x[lang], x.ko).not.toMatch(/[ㄱ-ㅎㅏ-ㅣ가-힣]/);
    }
  });
  it('함께 나오는 깃털과 배지의 수는 그 장까지 모은 만큼이다', () => {
    for (const { id, l } of all) {
      const n = Number(id.match(/\d+/)![0]);
      if (l.prop?.badges !== undefined) expect(l.prop.badges, `${id} ${l.text.ko}`).toBeLessThanOrEqual(n);
      if (l.prop?.feathers) expect(Math.max(...l.prop.feathers), `${id} ${l.text.ko}`).toBeLessThan(n);
    }
  });
  it('무대에는 말하는 사람이 늘 서 있고, 상대는 자리를 옮기지 않는다', () => {
    for (const c of AEGIS_STORY_CHAPTERS) for (const lines of [c.openingDialogue, c.crashDialogue ?? [], c.endingDialogue]) {
      let before = stageAt(lines, 0);
      lines.forEach((l, i) => {
        const at = stageAt(lines, i);
        if (l.pokemonId) expect(at.some(x => x?.pokemonId === l.pokemonId), `${c.id} ${i}`).toBe(true);
        for (const s of [0, 1]) if (at[s] && at[s]!.pokemonId !== l.pokemonId) expect(at[s]!.pokemonId).toBe(before[s]?.pokemonId);
        before = at;
      });
    }
  });
  it('별: 라이프를 잃지 않으면 셋, 열다섯까지 잃으면 둘, 더 잃어도 깨면 하나', () => {
    const stars = (livesLost: number) => StoryProgressService.computeStars({ livesLost, totalLives: 50, wavesCleared: 30, targetWaves: 30 });
    expect([0, 1, 15, 16, 49].map(stars)).toEqual([3, 2, 2, 1, 1]);
  });
});
