# 示例作品：demo_story
# 说明：这里只放通用占位内容，用来看标签、类型集合、选项、顺序续接怎么写成文本。

label start(text, audio):
media audio demo_bgm.ogg

这是 start 场景的第一段示例正文，用来确认正文能正常分页。排版是按真实字宽算的，所以中文、英文混排不会把一行撑出边界。

这是第二段示例正文，段落之间用空行分开。翻页键是空格或右方向键，往回翻是左方向键；如果这一页不是最后一页，选项不会提前出现。

这是第三段示例正文，用来把内容撑到多页。现代阅读器的重点是把字排舒服：字号、行距、字族都能调，调完当前场景会立刻重新分页，页码也不会越界。

这是第四段示例正文。氛围是小说的基本功，也是必须的，所以后面接音频和视频的时候，它们要跟着场景走，而不是一直挂在后台。

这是第五段示例正文，翻到这一页的末尾，选项才会出现。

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
