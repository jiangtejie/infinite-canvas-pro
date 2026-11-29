package model

// TeamorouterVideoModelSpec 是 TeamoRouter 视频模型目录中与生成相关的受控子集。
type TeamorouterVideoModelSpec struct {
	Name                 string   `json:"name,omitempty"`
	Durations            []string `json:"durations,omitempty"`
	Resolutions          []string `json:"resolutions,omitempty"`
	AspectRatios         []string `json:"aspectRatios,omitempty"`
	PromptCharacterLimit int      `json:"promptCharacterLimit,omitempty"`
	ModelType            string   `json:"modelType,omitempty"`
	ImageInput           bool     `json:"imageInput,omitempty"`
	VideoInput           bool     `json:"videoInput,omitempty"`
	AudioInput           bool     `json:"audioInput,omitempty"`
	Audio                bool     `json:"audio,omitempty"`
	AudioConfigurable    bool     `json:"audioConfigurable,omitempty"`
	EndImageInput        bool     `json:"endImageInput,omitempty"`
	ReferenceImages      bool     `json:"referenceImages,omitempty"`
}

type TeamorouterVideoModelSpecs map[string]TeamorouterVideoModelSpec
