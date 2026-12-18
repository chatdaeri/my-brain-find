# my-brain-find (4판)

세컨브레인에서 자료를 찾아 근거와 함께 답하는 스킬입니다.

메일 · 일정 · 메신저 · 저장소 · 글 · 파일을 프로젝트 · 고객 · 종류 · 기간 · 낱말로 한 번에 찾습니다.

## 설치

이 스킬은 [my-brain-setup](https://github.com/chatdaeri/my-brain-setup)으로 만든 세컨브레인에서 씁니다. 처음이면 그 저장소의 README에 있는 설치 글을 붙여 넣으세요. 네 스킬이 함께 깔립니다.

이 스킬만 따로 받을 때(Claude Code 예):

```bash
git clone https://github.com/chatdaeri/my-brain-find ~/.claude/skills/my-brain-find
```

ChatGPT 앱(Codex) · Antigravity는 `~/.agents/skills/my-brain-find`에 둡니다.

## 쓰는 법

작업폴더(`brain`의 위 폴더)를 연 새 대화에서 말합니다.

| 부르는 말 | 하는 일 |
|---|---|
| 겨울 포스터 어떻게 됐어? | 프로젝트 요약과 관련 문서로 답함 |
| 지난주에 온 메일 찾아줘 | 출처와 기간으로 찾음 |
| ○○ 뷰에 뭐가 모였어? | 그 뷰의 요약으로 답하고, 더 필요하면 뷰에 모인 자료를 엶 |
| 그 견적서 어디 있어? | 파일 위치를 답함 |

찾기 도구(`scripts/find.mjs`)는 Node.js로 돌고, 읽기만 하며 인터넷에 연결하지 않습니다. PDF · 엑셀은 이름 · 요약 · 태그로 찾습니다.

## 새 판으로 바꿀 때

```bash
git -C ~/.claude/skills/my-brain-find pull
```

네 스킬은 같은 판으로 맞춥니다. 바꾼 뒤 "도구 다시 깔아줘"라고 말하면 작업폴더의 도구도 바뀝니다.


