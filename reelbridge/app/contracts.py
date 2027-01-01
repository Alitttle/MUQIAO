import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

MARKETS = {"en-US": "美国", "pt-BR": "巴西", "es-MX": "墨西哥", "ja-JP": "日本"}
PLATFORMS = {
    "TikTok": ("https://www.tiktok.com/tiktokstudio/upload", ("tiktok.com",)),
    "YouTube": ("https://studio.youtube.com/", ("youtube.com", "youtu.be")),
    "Facebook": ("https://www.facebook.com/", ("facebook.com", "fb.watch")),
    "Instagram": ("https://www.instagram.com/", ("instagram.com",)),
    "LinkedIn": ("https://www.linkedin.com/feed/", ("linkedin.com",)),
}


class Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


def language(value, required=False):
    if not value and not required:
        return ""
    if not re.fullmatch(r"(mixed|und|[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*)", value):
        raise ValueError("请输入语言代码，例如 en、zh-CN 或 mixed")
    return value


class ProjectInput(Input):
    name: str = Field(min_length=1, max_length=140)
    context: str = Field(default="", max_length=4000)
    source: str = Field(default="", max_length=32)
    locales: list[Literal["en-US", "pt-BR", "es-MX", "ja-JP"]] = Field(min_length=1, max_length=4)
    glossary: str = Field(default="", max_length=6000)
    voices: dict[str, Literal["A", "B"]] = Field(default_factory=dict, max_length=100)

    @field_validator("source")
    @classmethod
    def valid_source(cls, value):
        return language(value)

    @field_validator("locales")
    @classmethod
    def distinct(cls, value):
        return list(dict.fromkeys(value))


class ProjectUpdate(ProjectInput):
    previous: ProjectInput | None = None


class SourceInput(Input):
    source: str = Field(min_length=2, max_length=32)

    @field_validator("source")
    @classmethod
    def valid_source(cls, value):
        return language(value, True)


class Cue(Input):
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    start: int = Field(ge=0)
    end: int = Field(gt=0)
    speaker: str = Field(default="", max_length=80)
    lang: str = Field(default="", max_length=32)
    source: str = Field(min_length=1, max_length=1000)
    target: str = Field(default="", max_length=1000)

    @field_validator("lang")
    @classmethod
    def valid_lang(cls, value):
        return language(value)


class Subtitles(Input):
    base: str | None = None
    segments: list[Cue] = Field(min_length=1, max_length=500)


class ImportTranslation(Subtitles):
    source: Literal["es", "en", "pt", "ja", "zh", "fr", "ko"]
    original_language: str = Field(min_length=2, max_length=32)

    @field_validator("original_language")
    @classmethod
    def validate_original_language(cls, value):
        return language(value, True)


LipSide = Literal["auto", "left", "center", "right", "skip"]


LipCue = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")]
# Signed milliseconds of visual delay. One UI step is two acoustic encoder ticks.
LipDelay = Annotated[int, Field(strict=True, ge=-240, le=240, multiple_of=40)]


class LipOptions(Input):
    lip_sync: bool = False
    lip_targets: dict[LipCue, LipSide] = Field(default_factory=dict, max_length=500)
    lip_delays: dict[LipCue, LipDelay] = Field(default_factory=dict, max_length=500)


class LipPreview(Input):
    base: str = Field(min_length=1, max_length=64)
    cue: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    take: str = Field(min_length=1, max_length=64)
    target: LipSide = "auto"
    delay_ms: LipDelay = 0


class JobInput(LipOptions):
    kind: Literal["asr", "translate", "tts", "render"]
    key: str = Field(min_length=8, max_length=100)
    base: str | None = None
    from_revision: str | None = Field(default=None, min_length=1, max_length=64)
    translation_mode: Literal["auto", "fast", "context"] = "auto"
    cues: list[str] = Field(default_factory=list, max_length=500)
    takes: dict[str, str] = Field(default_factory=dict, max_length=500)
    background: str | None = None
    quality: Literal["preview", "standard", "high"] = "standard"
    voice: Literal["project", "A", "B"] = "project"
    speed: float = Field(default=1.0, ge=0.75, le=1.5)


class ConfirmStep(LipOptions):
    """Confirm only the draft or individual takes shown in the guided editor."""

    stage: Literal["subtitles", "voices"]
    key: str = Field(min_length=8, max_length=100)
    base: str = Field(min_length=1, max_length=64)
    start_next: bool = False
    background: str | None = Field(default=None, min_length=1, max_length=64)
    segments: list[Cue] | None = Field(default=None, min_length=1, max_length=500)
    takes: dict[str, str] = Field(default_factory=dict, max_length=500)


class FileTranslation(Input):
    project: str | None = Field(default=None, min_length=1, max_length=64)
    translation_mode: Literal["auto", "fast", "context"] = "auto"
    source: Literal["es", "en", "pt", "ja", "zh", "fr", "ko"]
    target: Literal["en-US", "pt-BR", "es-MX", "ja-JP"]
    segments: list[Cue] = Field(min_length=1, max_length=500)


class PreviewSpeech(Input):
    target: Literal["en-US", "pt-BR", "es-MX", "ja-JP"]
    text: str = Field(min_length=1, max_length=1000)
    voice: Literal["A", "B"] = "A"


class DubPreview(Input):
    lip_sync: bool = False
    segments: list[Cue] = Field(min_length=1, max_length=120)


class ReviewInput(Input):
    decision: Literal["approved", "changes", "rejected"]
    comment: str = Field(default="", max_length=2000)


class ChangeRequest(Input):
    comment: str = Field(min_length=1, max_length=2000)


class ChannelInput(Input):
    platform: Literal["TikTok", "YouTube", "Facebook", "Instagram", "LinkedIn"]
    account: str = Field(min_length=1, max_length=120)


class PublishInput(ChannelInput):
    media: str
    cover: str | None = Field(default=None, min_length=1, max_length=64)
    scheduled_at: int | None = Field(default=None, ge=1, le=253402300799)
    title: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=4000)
    tags: str = Field(default="", max_length=500)


class PublicationBatch(Input):
    variants: list[PublishInput] = Field(min_length=1, max_length=20)


class PublicationSchedule(Input):
    scheduled_at: int | None = Field(ge=1, le=253402300799)
    previous: int | None


class Receipt(Input):
    status: Literal["manual", "published", "failed", "unknown"]
    url: str = Field(default="", max_length=1500)


Password = Annotated[str, StringConstraints(min_length=8, max_length=128, strip_whitespace=False)]


class Credentials(Input):
    login: str = Field(min_length=3, max_length=100, pattern=r"^[a-zA-Z0-9_.+@-]+$")
    password: Password


class Member(Credentials):
    name: str = Field(min_length=1, max_length=120)
    role: Literal["Editor", "Reviewer", "Publisher", "Viewer"] = "Editor"
