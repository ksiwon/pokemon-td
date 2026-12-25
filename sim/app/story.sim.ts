// sim/app/story.sim.ts — 스토리 대본의 사실 점검(그림·깃털·종족값). 대사를 고칠 때 앞뒤가 어긋나면 여기서 걸린다.
import { describe, it, expect } from 'vitest';
import { AEGIS_STORY_CHAPTERS } from '../../src/data/storyChapters';
import { dialogueSpriteUrl } from '../../src/utils/storySprite';

const all = AEGIS_STORY_CHAPTERS.flatMap(c => [...c.openingDialogue, ...c.endingDialogue].map(l => ({ id: c.id, l })));

describe('스토리 대본', () => {
  it('말하는 사람의 그림은 대사에 적힌 포켓몬이다', () => {
    for (const { id, l } of all) {
      if (l.pokemonId) expect(dialogueSpriteUrl(l), `${id} ${l.speaker}`).toMatch(new RegExp(`/${l.pokemonId}\\.png$`));
      else expect(l.speaker ?? '', `${id} 그림 없는 대사`).not.toMatch(/\S/);
    }
  });
  it('6장 끝에 나타나는 사람은 파치리스다', () => {
    const ch6 = AEGIS_STORY_CHAPTERS[5];
    const who = ch6.endingDialogue.filter(l => l.speaker === '???');
    expect(who.length).toBeGreaterThan(0);
    for (const l of who) expect(dialogueSpriteUrl(l)).toMatch(/\/417\.png$/);
  });
});
