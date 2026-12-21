/*
 * The board's component library: everything a system-design board tends to
 * need, drawn as plain Excalidraw shapes in the board's style. Each kind of
 * component has a shape (a database is a cylinder, a queue has slots…) and its
 * group's colour, so a board reads at a glance.
 *
 * Every element a component adds carries `customData.doodle` (the component's
 * id), so a board can be read back as a list of components later.
 */
import { convertToExcalidrawElements, FONT_FAMILY } from '@excalidraw/excalidraw';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

/** Stored colours. The board's dark theme shows them as the app's palette (see Whiteboard.tsx). */
export const INKS = {
  ink: '#1e1e1e',
  muted: '#54565f',
  amber: '#964e00',
  teal: '#005d4b',
  blue: '#1f49a1',
  purple: '#5f339d',
  coral: '#c43c29',
} as const;
export type Ink = keyof typeof INKS;

/** How each ink looks on screen, for the palette's previews. */
export const SHOWN: Record<Ink, string> = {
  ink: '#d3d3d3',
  muted: '#a1a3ab',
  amber: '#d79956',
  teal: '#71c1b2',
  blue: '#8fb3ff',
  purple: '#c9a4ff',
  coral: '#ff8a7a',
};

export type Shape =
  | 'box' // a service, a cache…
  | 'stack' // something that runs as many copies
  | 'cylinder' // anything that stores data
  | 'queue' // a box with slots: queues, logs, topics
  | 'diamond' // a decision or a router
  | 'circle' // a ring, a function, a node
  | 'cloud' // outside your system (dashed)
  | 'person' // a user or an operator
  | 'boundary' // a region, zone or network that holds other parts (dashed, behind)
  | 'note' // a handwritten note
  | 'step'; // a numbered marker for walking through a flow

export interface Component {
  id: string;
  name: string;
  /** Extra words the search matches: products, synonyms. Never drawn. */
  keywords?: string;
  shape: Shape;
  ink: Ink;
}

export interface ComponentGroup {
  name: string;
  ink: Ink;
  shape: Shape;
  items: (string | [name: string, keywords?: string, shape?: Shape])[];
}

/* Compact source for the library: [name, search words, shape if not the group's]. */
const GROUPS: ComponentGroup[] = [
  {
    name: 'Clients & users',
    ink: 'ink',
    shape: 'box',
    items: [
      ['User', 'person actor customer', 'person'],
      ['Admin / operator', 'person staff support', 'person'],
      ['Web browser', 'client spa frontend'],
      ['Mobile app', 'ios android client'],
      ['Desktop app', 'client electron'],
      ['IoT device', 'sensor device edge'],
      ['Smart TV / console', 'device client'],
      ['Admin console', 'internal tool backoffice'],
      ['Partner client', 'b2b third party api consumer'],
      ['Bot / crawler', 'scraper spider'],
      ['Driver app', 'rider courier client'],
      ['Merchant app', 'seller restaurant client'],
    ],
  },
  {
    name: 'Edge & networking',
    ink: 'ink',
    shape: 'box',
    items: [
      ['Internet', 'public network www', 'cloud'],
      ['DNS', 'route53 domain resolve'],
      ['GeoDNS / Anycast', 'latency routing dns'],
      ['CDN', 'cloudfront akamai fastly edge cache static'],
      ['Edge PoP', 'point of presence edge'],
      ['WAF', 'web application firewall security'],
      ['DDoS shield', 'scrubbing protection'],
      ['Firewall', 'security group acl'],
      ['Load balancer', 'lb alb elb nginx haproxy'],
      ['L4 load balancer', 'tcp nlb lb'],
      ['L7 load balancer', 'http alb lb'],
      ['Reverse proxy', 'nginx envoy'],
      ['API gateway', 'kong apigee ingress'],
      ['GraphQL gateway', 'federation apollo'],
      ['WebSocket gateway', 'realtime connection server ws'],
      ['Rate limiter', 'throttle token bucket quota'],
      ['Auth service', 'identity oauth oidc sso jwt login'],
      ['Service mesh', 'sidecar istio linkerd envoy'],
      ['NAT gateway', 'egress'],
      ['VPN / private link', 'peering tunnel'],
      ['Ingress controller', 'kubernetes k8s'],
    ],
  },
  {
    name: 'Compute & services',
    ink: 'amber',
    shape: 'box',
    items: [
      ['Service', 'api backend app server'],
      ['Service ×N', 'replicas horizontal scale stateless', 'stack'],
      ['Web server', 'http frontend'],
      ['App server', 'backend'],
      ['Backend for frontend', 'bff'],
      ['Worker ×N', 'consumer background jobs', 'stack'],
      ['Consumer', 'subscriber reader'],
      ['Cron / scheduler', 'periodic timer job'],
      ['Batch job', 'offline nightly'],
      ['Serverless function', 'lambda cloud function faas', 'circle'],
      ['Container / pod', 'docker kubernetes'],
      ['Virtual machine', 'vm ec2 host'],
      ['Coordinator', 'orchestrator master control plane'],
      ['Leader (elected)', 'raft paxos primary'],
      ['Workflow engine', 'temporal step functions airflow saga'],
      ['Stream processor', 'flink streams spark streaming'],
      ['MapReduce / Spark job', 'hadoop batch compute'],
      ['ETL pipeline', 'extract transform load ingestion'],
      ['ML inference', 'model serving predict'],
      ['ML training', 'gpu train pipeline'],
      ['LLM serving', 'gpu inference vllm tokens'],
      ['Embedding service', 'vector encode'],
      ['Media transcoder', 'video encode ffmpeg hls dash'],
      ['Image processor', 'resize thumbnail'],
      ['Web crawler', 'fetcher spider'],
      ['URL frontier', 'crawler queue scheduler'],
      ['Matching engine', 'order book trade dispatch'],
      ['Search service', 'query'],
      ['Indexer', 'search ingestion'],
      ['Ranking service', 'scoring relevance'],
      ['Recommendation service', 'recs personalization'],
      ['Feed service', 'timeline news feed'],
      ['Fan-out service', 'fanout write timeline push'],
      ['Notification service', 'push email sms alerts'],
      ['Chat service', 'messaging'],
      ['Presence service', 'online status heartbeat'],
      ['Location service', 'geo gps tracking'],
      ['Geo index service', 'quadtree geohash s2 nearby'],
      ['Payment service', 'checkout billing charge'],
      ['Ledger service', 'accounting double entry'],
      ['Billing / metering', 'usage invoice'],
      ['Fraud detection', 'risk scoring'],
      ['Booking service', 'reservation inventory hold'],
      ['Inventory service', 'stock'],
      ['Order service', 'checkout'],
      ['Pricing service', 'surge dynamic'],
      ['User service', 'profile account'],
      ['Media upload service', 'presigned upload'],
      ['Analytics service', 'reporting'],
      ['Aggregator', 'rollup counts per minute'],
      ['ID generator', 'snowflake ticket counter base62 unique'],
      ['Shortener / encoder', 'hash base62'],
      ['Signaling server', 'webrtc'],
      ['Media server (SFU)', 'webrtc video conferencing mcu'],
      ['TURN / STUN', 'nat traversal webrtc'],
      ['Collaboration server', 'ot crdt editor'],
      ['Sync service', 'file sync delta'],
      ['Ad server', 'ads auction bidding'],
      ['A/B assignment', 'experiment bucketing'],
    ],
  },
  {
    name: 'Data stores',
    ink: 'blue',
    shape: 'cylinder',
    items: [
      ['Database', 'sql relational rdbms postgres mysql'],
      ['Primary DB', 'leader master writer'],
      ['Read replica', 'follower slave reader'],
      ['Sharded DB', 'partitioned horizontal'],
      ['Distributed SQL', 'newsql spanner cockroach yugabyte'],
      ['Document DB', 'mongodb nosql json'],
      ['Key-value store', 'dynamodb kv riak'],
      ['Wide-column store', 'cassandra hbase bigtable scylla'],
      ['Graph DB', 'neo4j social graph'],
      ['Time-series DB', 'influx timescale prometheus tsdb'],
      ['Vector DB', 'embeddings ann pinecone pgvector milvus'],
      ['Search index', 'elasticsearch opensearch lucene inverted'],
      ['In-memory DB', 'redis memdb'],
      ['Ledger / append-only', 'immutable log journal'],
      ['Event store', 'event sourcing'],
      ['Object store', 'blob s3 gcs bucket files images video'],
      ['File system', 'hdfs nfs gfs'],
      ['Block storage', 'ebs disk volume'],
      ['Data warehouse', 'snowflake bigquery redshift'],
      ['Data lake', 'parquet iceberg delta s3'],
      ['OLAP store', 'clickhouse druid pinot analytics'],
      ['Metadata store', 'catalog'],
      ['Feature store', 'ml features'],
      ['Geo / spatial DB', 'postgis'],
      ['Archive / cold storage', 'glacier tape'],
      ['Backup', 'snapshot'],
    ],
  },
  {
    name: 'Caching',
    ink: 'teal',
    shape: 'box',
    items: [
      ['Cache', 'redis memcached lru'],
      ['Cache cluster', 'distributed redis cluster', 'stack'],
      ['Local cache', 'in-process in-memory'],
      ['Read-through cache', 'cache aside'],
      ['Write-through cache', ''],
      ['Write-back cache', 'write behind'],
      ['Session store', 'sessions tokens'],
      ['Counter store', 'redis incr rate limit'],
      ['Leaderboard (sorted set)', 'zset ranking redis'],
      ['Bloom filter', 'probabilistic membership', 'circle'],
      ['Count-min sketch', 'heavy hitters top k', 'circle'],
      ['HyperLogLog', 'unique count cardinality', 'circle'],
      ['Precomputed results', 'materialized view'],
    ],
  },
  {
    name: 'Messaging & events',
    ink: 'purple',
    shape: 'queue',
    items: [
      ['Message queue', 'sqs rabbitmq mq'],
      ['Log / stream', 'kafka kinesis pulsar partitioned'],
      ['Pub/sub topic', 'sns topic fanout'],
      ['Event bus', 'eventbridge'],
      ['Task queue', 'celery sidekiq jobs'],
      ['Priority queue', 'heap'],
      ['Delay / retry queue', 'backoff scheduled'],
      ['Dead-letter queue', 'dlq poison'],
      ['Click events', 'analytics log'],
      ['Change data capture', 'cdc debezium binlog wal'],
      ['Transactional outbox', 'outbox relay'],
      ['Webhook dispatcher', 'callbacks', 'box'],
      ['Email', 'smtp ses sendgrid', 'box'],
      ['SMS gateway', 'twilio text', 'box'],
      ['Push notifications', 'apns fcm', 'box'],
      ['WebSocket / SSE channel', 'realtime server sent events long poll'],
    ],
  },
  {
    name: 'Coordination & platform',
    ink: 'muted',
    shape: 'box',
    items: [
      ['Service discovery', 'consul eureka registry'],
      ['Config service', 'dynamic config'],
      ['Coordination service', 'zookeeper etcd chubby consensus'],
      ['Distributed lock', 'redlock lease mutex'],
      ['Consistent hash ring', 'hashing partitioning virtual nodes', 'circle'],
      ['Secrets / KMS', 'vault keys encryption'],
      ['Feature flags', 'launchdarkly toggles'],
      ['Schema registry', 'avro protobuf'],
      ['Job scheduler', 'distributed cron'],
      ['Idempotency store', 'dedupe keys'],
      ['Circuit breaker', 'resilience hystrix'],
      ['Load shedder', 'admission control backpressure'],
      ['Saga orchestrator', 'distributed transaction compensation'],
      ['Two-phase commit', '2pc coordinator'],
      ['Gossip / membership', 'swim failure detection'],
      ['Heartbeat monitor', 'health liveness'],
      ['Autoscaler', 'hpa scaling'],
      ['CI/CD', 'deploy pipeline'],
      ['Container registry', 'images'],
    ],
  },
  {
    name: 'Observability',
    ink: 'muted',
    shape: 'box',
    items: [
      ['Metrics', 'prometheus statsd datadog'],
      ['Logs', 'elk loki splunk logging'],
      ['Tracing', 'jaeger zipkin opentelemetry'],
      ['Alerting / on-call', 'pagerduty'],
      ['Dashboards', 'grafana'],
      ['Audit log', 'compliance'],
      ['Health checks', 'probe'],
      ['Error tracking', 'sentry'],
    ],
  },
  {
    name: 'External',
    ink: 'coral',
    shape: 'cloud',
    items: [
      ['Third-party API', 'external vendor'],
      ['Payment provider', 'stripe adyen psp'],
      ['Bank / card network', 'visa mastercard ach'],
      ['Maps provider', 'google maps routing tiles'],
      ['Email provider', 'ses sendgrid'],
      ['SMS provider', 'twilio'],
      ['Push provider', 'apns fcm'],
      ['Identity provider', 'okta auth0 google sso'],
      ['LLM API', 'model provider'],
      ['Partner system', 'b2b'],
    ],
  },
  {
    name: 'Boundaries & notes',
    ink: 'muted',
    shape: 'boundary',
    items: [
      ['Region', 'us-east datacenter geo'],
      ['Availability zone', 'az'],
      ['VPC / private network', 'subnet'],
      ['Data center', 'dc'],
      ['Cluster', 'kubernetes k8s'],
      ['Trust boundary', 'security'],
      ['Shard / partition', 'sharding'],
      ['Async boundary', 'offline'],
      ['Note', 'comment annotation text', 'note'],
      ['Step', 'number marker sequence flow', 'step'],
      ['Decision', 'branch condition if', 'diamond'],
    ],
  },
];

export const LIBRARY: { name: string; ink: Ink; items: Component[] }[] = GROUPS.map((g) => ({
  name: g.name,
  ink: g.ink,
  items: g.items.map((it) => {
    const [name, keywords, shape] = typeof it === 'string' ? [it] : it;
    const ink: Ink = shape === 'note' || shape === 'step' ? 'amber' : g.ink;
    return { id: slug(name), name, keywords, shape: shape ?? g.shape, ink };
  }),
}));

export const COMPONENTS = new Map(LIBRARY.flatMap((g) => g.items.map((c) => [c.id, c] as const)));

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Components whose name or search words contain every word typed. */
export function searchComponents(q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return LIBRARY;
  return LIBRARY.map((g) => ({
    ...g,
    items: g.items.filter((c) => {
      const hay = `${c.name} ${c.keywords ?? ''} ${g.name}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }),
  })).filter((g) => g.items.length);
}

/** The best match for a search, for Enter: a name that starts with it, then a name that has it, then the rest. */
export function bestComponent(q: string) {
  const query = q.trim().toLowerCase();
  const hits = searchComponents(q).flatMap((g) => g.items);
  const score = (c: Component) => {
    const name = c.name.toLowerCase();
    if (name.startsWith(query)) return 0;
    if (name.includes(query)) return 1;
    if ((c.keywords ?? '').toLowerCase().split(/\s+/).includes(query)) return 2;
    return 3;
  };
  return hits.reduce<Component | undefined>((best, c) => (!best || score(c) < score(best) ? c : best), undefined);
}

/* ── Drawing ─────────────────────────────────────────────────────────────── */

const SIZE: Record<Shape, [number, number]> = {
  box: [170, 72],
  stack: [170, 72],
  cylinder: [160, 110],
  queue: [200, 64],
  diamond: [200, 124],
  circle: [180, 112],
  cloud: [190, 84],
  person: [120, 112],
  boundary: [460, 300],
  note: [220, 30],
  step: [44, 44],
};

export function componentSize(c: Component) {
  return SIZE[c.shape];
}

export interface Placed {
  elements: ExcalidrawElement[];
  /** The element whose text to edit right after placing it. */
  labelOf: string;
  /** The group the parts share, if more than one shape. */
  groupId: string | null;
  /** Regions go behind everything else. */
  behind: boolean;
}

/**
 * Draws a component with its top-left corner at x, y. `step` numbers a new
 * step marker.
 */
export function placeComponent(c: Component, x: number, y: number, step = 1): Placed {
  const color = INKS[c.ink];
  const [w, h] = SIZE[c.shape];
  const base = { strokeColor: color, backgroundColor: 'transparent', strokeWidth: 2, roughness: 0 } as const;
  const font = FONT_FAMILY.Excalifont;
  const label = (text: string, extra: Record<string, unknown> = {}) => ({ label: { text, fontSize: 20, fontFamily: font, strokeColor: color, ...extra } });
  const rounded = { roundness: { type: 3 } }; // ROUNDNESS.ADAPTIVE_RADIUS
  const s: ExcalidrawElementSkeleton[] = [];
  /** A line through absolute points. Excalidraw measures (and clips) a line from its first point, so that's its origin. */
  const line = (pts: number[][], extra: Record<string, unknown> = {}) => {
    const [ox, oy] = pts[0];
    const rel = pts.map(([px, py]) => [px - ox, py - oy]);
    const xs = rel.map((q) => q[0]);
    const ys = rel.map((q) => q[1]);
    return {
      type: 'line',
      x: ox,
      y: oy,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      points: rel,
      ...base,
      ...extra,
    } as ExcalidrawElementSkeleton;
  };

  switch (c.shape) {
    case 'box':
      s.push({ type: 'rectangle', x, y, width: w, height: h, ...base, ...rounded, ...label(c.name) } as ExcalidrawElementSkeleton);
      break;
    case 'stack':
      for (const d of [12, 6])
        s.push({ type: 'rectangle', x: x + d, y: y - d, width: w, height: h, ...base, ...rounded, opacity: d === 12 ? 45 : 70 } as ExcalidrawElementSkeleton);
      s.push({ type: 'rectangle', x, y, width: w, height: h, ...base, ...rounded, ...label(c.name) } as ExcalidrawElementSkeleton);
      break;
    case 'cylinder': {
      const ry = 14;
      const bottom = Array.from({ length: 17 }, (_, i) => {
        const t = (Math.PI * i) / 16;
        return [x + w / 2 - (w / 2) * Math.cos(t), y + h - ry + ry * Math.sin(t)];
      });
      s.push(
        { type: 'ellipse', x, y, width: w, height: 2 * ry, ...base } as ExcalidrawElementSkeleton,
        line([[x, y + ry], ...bottom, [x + w, y + ry]], { roundness: null }),
        { type: 'rectangle', x, y: y + 2 * ry, width: w, height: h - 3 * ry, ...base, strokeColor: 'transparent', ...label(c.name) } as ExcalidrawElementSkeleton,
      );
      break;
    }
    case 'queue': {
      s.push({ type: 'rectangle', x, y, width: w, height: h, ...base, ...rounded, ...label(c.name, { textAlign: 'left' }) } as ExcalidrawElementSkeleton);
      for (const dx of [40, 28, 16])
        s.push(line([[x + w - dx, y + 14], [x + w - dx, y + h - 14]], { strokeWidth: 1.5 }));
      break;
    }
    case 'diamond':
      s.push({ type: 'diamond', x, y, width: w, height: h, ...base, ...rounded, ...label(c.name, { fontSize: 18 }) } as ExcalidrawElementSkeleton);
      break;
    case 'circle':
      s.push({ type: 'ellipse', x, y, width: w, height: h, ...base, ...label(c.name, { fontSize: 17 }) } as ExcalidrawElementSkeleton);
      break;
    case 'cloud':
      s.push({ type: 'ellipse', x, y, width: w, height: h, ...base, strokeStyle: 'dashed', ...label(c.name, { fontSize: 18 }) } as ExcalidrawElementSkeleton);
      break;
    case 'person': {
      const cx = x + w / 2;
      s.push(
        { type: 'ellipse', x: cx - 12, y, width: 24, height: 24, ...base } as ExcalidrawElementSkeleton,
        line([[cx, y + 24], [cx, y + 54]]),
        line([[cx - 20, y + 32], [cx + 20, y + 32]]),
        line([[cx - 16, y + 74], [cx, y + 54], [cx + 16, y + 74]]),
        { type: 'rectangle', x, y: y + 78, width: w, height: 34, ...base, strokeColor: 'transparent', ...label(c.name, { fontSize: 18 }) } as ExcalidrawElementSkeleton,
      );
      break;
    }
    case 'boundary':
      s.push(
        { type: 'rectangle', x, y, width: w, height: h, ...base, ...rounded, strokeStyle: 'dashed', strokeWidth: 1.5 } as ExcalidrawElementSkeleton,
        { type: 'text', x: x + 14, y: y + 10, text: c.name, fontSize: 16, fontFamily: font, strokeColor: color } as ExcalidrawElementSkeleton,
      );
      break;
    case 'note':
      s.push({ type: 'text', x, y, text: 'Note', fontSize: 18, fontFamily: font, strokeColor: color, angle: -0.03 } as ExcalidrawElementSkeleton);
      break;
    case 'step':
      s.push({ type: 'ellipse', x, y, width: w, height: h, ...base, ...label(String(step), { fontSize: 18 }) } as ExcalidrawElementSkeleton);
      break;
  }

  const made = convertToExcalidrawElements(s, { regenerateIds: true }) as ExcalidrawElement[];
  const parts = made.filter((e) => !(e.type === 'text' && e.containerId));
  const groupId = parts.length > 1 ? `cmp-${Math.random().toString(36).slice(2, 10)}` : null;
  const elements = made.map(
    (e) =>
      ({
        ...e,
        groupIds: groupId ? [groupId] : [],
        customData: { doodle: c.id, ...(c.shape === 'boundary' ? { boundary: true } : {}) },
      }) as ExcalidrawElement,
  );
  // What to type into first: a shape's label, or the text itself.
  const holder =
    elements.find((e) => e.boundElements?.some((b) => b.type === 'text')) ?? elements.find((e) => e.type === 'text') ?? elements[0];
  return { elements, labelOf: holder.id, groupId, behind: c.shape === 'boundary' };
}
