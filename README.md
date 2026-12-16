#  Political Topics and Hate Speech in Philippine Social Media

Interactive data-storytelling website for a computational social science study.

## Overview

Using label-blind BERTopic clustering (`paraphrase-multilingual-MiniLM-L12-v2`, UMAP, and HDBSCAN), Monroe Fightin' Words log-odds, bounded n-gram analysis, and Tagalog named-entity recognition (`calamanCy`), this project examines **17,596 cleaned tweets** from the 2016 Philippine presidential election (`jcblaise/hatespeech_filipino`, citing Cabasag et al., 2019).


## Local Preview

```sh
python -m http.server 8765
```

Then open `http://localhost:8765`.
