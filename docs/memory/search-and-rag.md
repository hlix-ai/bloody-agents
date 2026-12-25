# Search and RAG

`bloody.search` (`packages/search`, `caps: [.Clock, .Scheduler, .Stdio]`) provides pluggable vector search, deterministic offline embeddings, UTF-8-safe document chunking, lexical reranking, and per-thread semantic message recall. It depends only on `bloody` and can run anywhere, including tests and Wasm builds.

## Vector store service (`Vectors`)

```blood
@derive(Eq, Show, std.Json)
pub struct VectorDoc {
    pub id: str,
    pub text: str,
    pub vector: Vec<f64>,
    pub metadata: str = "",
}

@derive(Eq, Show, std.Json)
pub struct Hit {
    pub id: str,
    pub text: str,
    pub score: f64,
    pub metadata: str = "",
}

pub shareable service Vectors {
    fn upsert(namespace_id: str, doc: VectorDoc)
    fn search(namespace_id: str, query: [f64], top_k: u64) -> Vec<Hit>
    fn delete(namespace_id: str, id: str) -> bool
}
```

- `Vectors.Memory` stores documents in memory partitioned by `namespace_id`, replacing any existing entry with the same `id` on `upsert` and ranking `search` results by `cosine_similarity` in descending order.
- `cosine_similarity(a: [f64], b: [f64]) -> f64` returns `0.0` for empty, mismatched-length, or zero-norm vectors.
- Custom vector databases implement the `Vectors` service as a Blood `layer` wired with `provide`.

## Embeddings (`Embedder`)

```blood
pub shareable service Embedder {
    fn embed(text: str) -> Vec<f64>
}
```

`Embedder.Hash(dims: u64)` provides a deterministic offline embedder using signed feature hashing over lowercase ASCII alphanumeric tokens (weight `2.0`) and character trigrams (weight `1.0`), producing an L2-normalized vector of length `dims` (or all zeros for empty input). Swap in a neural embedding backend by implementing `Embedder` with your provider client.

## Chunking, indexing, querying, and reranking

| Function | Signature | Behavior |
| --- | --- | --- |
| `split` | `split(text: str, chunk_size: u64, overlap: u64) -> Vec<str>` | Splits text into overlapping chunks up to `chunk_size` bytes on word and UTF-8 character boundaries |
| `index_document` | `index_document(namespace_id: str, doc_id: str, text: str, chunk_size: u64, overlap: u64) -> u64 needs { Vectors, Embedder }` | Splits and embeds `text`, upserts each chunk as `"$doc_id#$i"` with `metadata: doc_id`, and returns the chunk count |
| `query` | `query(namespace_id: str, question: str, top_k: u64) -> Vec<Hit> needs { Vectors, Embedder }` | Embeds `question` and returns up to `top_k` hits from `namespace_id` |
| `rerank` | `rerank(question: str, hits: [Hit], top_k: u64) -> Vec<Hit>` | Re-scores `hits` by blending vector similarity (`0.7`) with unique query-token lexical overlap (`0.3`) |

```blood
provide { bloody.search.Vectors.Memory, bloody.search.Embedder.Hash(64) } {
    let chunks = bloody.search.index_document(
        "kb",
        "refund-policy",
        "Refunds are allowed within 30 days of purchase for unused items.",
        120,
        20,
    )
    let raw = bloody.search.query("kb", "How long for refunds?", 5)
    let top = bloody.search.rerank("How long for refunds?", raw, 3)
}
```

## Per-thread semantic recall (`Recall`)

`Recall` scopes stored messages to `"recall/$thread_id"` inside `Vectors`:

```blood
pub fn Recall.remember(thread_id: str, msg_id: str, text: str)
    needs { Vectors, Embedder }

pub fn Recall.search(thread_id: str, question: str, top_k: u64) -> Vec<Hit>
    needs { Vectors, Embedder }
```

```blood
provide { bloody.search.Vectors.Memory, bloody.search.Embedder.Hash(64) } {
    bloody.search.Recall.remember("thread-7", "m1", "Customer prefers email updates.")
    let hits = bloody.search.Recall.search("thread-7", "contact preference", 3)
}
```

## Knowledge bases (`KnowledgeBase`)

`KnowledgeBase` (`packages/search/knowledge.blood`) wraps chunked page indexing and formatted retrieval under namespace `"kb/${kb.name}"`:

```blood
@derive(Eq, Show, std.Json)
pub struct KnowledgeBase {
    pub name: str,
    pub chunk_size: u64 = 400,
    pub overlap: u64 = 60,
}

pub fn KnowledgeBase.add_page(
    kb: KnowledgeBase,
    page_id: str,
    title: str,
    content: str,
) -> u64 needs { Vectors, Embedder }

pub fn KnowledgeBase.search_context(
    kb: KnowledgeBase,
    question: str,
    top_k: u64,
) -> str needs { Vectors, Embedder }
```

- `add_page` splits `content`, embeds each chunk, stores it with ID `"$page_id#$i"` and metadata `"title:$title"`, and returns the chunk count.
- `search_context` queries `"kb/${kb.name}"`, reranks up to `top_k` hits, and returns a numbered block (`"1. [title] text\n..."`) or `""` when no hits match.

## Combining with agents

You can expose `bloody.search.query` inside a tool arm on an `@derive(std.Json, ai.Toolset)` enum (so retrieved chunks are saved in the run log), or call `Recall.search` before building `Agent.instructions` alongside `bloody.agents.Notes`.

## Next steps

- [Threads and Notes](threads-and-notes.md) — Durable conversation logs and `Notes`
- [Tools and Approvals](../agents/tools-and-approvals.md) — Build retrieval tools with exhaustive `match`
- [Feature Matrix](../features.md) — Full roadmap
