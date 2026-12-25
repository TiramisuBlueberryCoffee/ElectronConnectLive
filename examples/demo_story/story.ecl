# 示例作品：demo_story
# 说明：这里只放通用占位内容，用来看标签、类型集合、选项、顺序续接怎么写成文本。

label start(text, audio):
media audio demo_bgm.ogg

这是 start 场景的第一段示例正文，用来确认正文能正常分页。

这是第二段示例正文，段落之间用空行分开。

choice "去森林" -> forest
choice "留在房间" -> room

label forest(text, video):
media video demo_clip.mp4

这是 forest 场景的示例正文，它声明了 video 类型。

next room

label room(text):

这是 room 场景的示例正文，它只声明了 text 类型。

next ending

label ending(text):

这是 ending 场景的示例正文，走到这里就没有后续了。
