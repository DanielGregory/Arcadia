"""Run 5's own dreams for engine v1.2 (the nightly): the dream model, loaded once, in place of the harness's placeholders.

world/v1/season.py asks its dream source for one dream at a time (source.dream(tag, r)); this answers with a fresh
dream from run 5, as v0's nightly does (world/tick.py dream_all), seeded from the season's random stream so a rerun
of the same season dreams the same dreams.
"""

from __future__ import annotations

from world.db import ROOT


class Run5Dreams:
    def __init__(self, R, device: str = "cpu"):
        from engine.sample import load
        D = R["dreaming"]
        self.D, self.device = D, device
        self.model, self.tok, _ = load(str(ROOT / D["model"]), device)

    def dream(self, tag: str, r) -> str:
        import torch
        from engine.sample import cut_to_last_sentence, generate_dream
        torch.manual_seed(r.randrange(2 ** 31))
        text, _closed = generate_dream(self.model, self.tok, "", self.D["side_max_tokens"], self.device, tag=tag, **self.D["settings"])
        return cut_to_last_sentence(text) or text

    def song(self, title: str, r) -> str:
        """A verse in run 5's <poem> voice, started from a legend's title (world/v12/songs.py)."""
        import torch
        from engine.sample import cut_to_last_sentence, generate_dream
        torch.manual_seed(r.randrange(2 ** 31))
        prompt = title.strip().rstrip(".") + "\n"
        text, _closed = generate_dream(self.model, self.tok, prompt, self.D.get("song_max_tokens", self.D["side_max_tokens"]),
                                       self.device, tag="poem", **self.D["settings"])
        text = cut_to_last_sentence(text) or text
        return text[len(prompt):] if text.startswith(prompt) else text

    def free(self) -> None:
        del self.model
