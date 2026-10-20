"""Probe a model on OpenRouter with a minimal claim-extraction call per document: status, finish
reason, claim count, tokens (incl. reasoning), cost, latency and serving provider. Responses are saved
beside the documents as <doc>.<model>.json.

usage: python3 -I probe_model.py <dir of .txt documents> [model]   (default meta/muse-spark-1.3-contributor)
"""
import json, sys, time, urllib.request, concurrent.futures, pathlib
import os
ENV = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'infra', '.env')
key = next(l.split('=',1)[1].strip().strip('"') for l in open(ENV) if l.startswith('OPENROUTER_API_KEY='))
docs = sorted(pathlib.Path(sys.argv[1]).glob('*.txt'))
model = sys.argv[2] if len(sys.argv) > 2 else 'meta/muse-spark-1.3-contributor'
schema = {"type":"object","additionalProperties":False,"required":["claims"],"properties":{"claims":{"type":"array","items":{"type":"object","additionalProperties":False,"required":["proposition","asserted_by","sentence"],"properties":{"proposition":{"type":"string"},"asserted_by":{"type":"string"},"sentence":{"type":"string"}}}}}}
def run(p):
    body = {"model": model, "messages":[{"role":"system","content":"You record what a news document reports, literally and with attribution. Keep the source's own words; quote loaded terms as the speaker's. Never judge truth."},{"role":"user","content":"<document>\n"+p.read_text()+"\n</document>\nList every claim with who asserts it and the exact sentence that carries it."}],
            "response_format":{"type":"json_schema","json_schema":{"name":"claims","strict":True,"schema":schema}},
            "reasoning":{"effort":"low"}, "max_tokens": 16000, "usage":{"include":True},
            "provider":{"require_parameters":True}}
    req = urllib.request.Request('https://openrouter.ai/api/v1/chat/completions', data=json.dumps(body).encode(), headers={'authorization':'Bearer '+key,'content-type':'application/json','x-title':'world-ledger probe'})
    t=time.time()
    try:
        with urllib.request.urlopen(req, timeout=300) as r: res=json.loads(r.read()); st=r.status
    except urllib.error.HTTPError as e:
        return p.stem[:8], e.code, e.read()[:400].decode(errors='replace'), time.time()-t
    return p.stem[:8], st, res, time.time()-t
with concurrent.futures.ThreadPoolExecutor(5) as ex:
    for name, st, res, dt in ex.map(run, docs):
        if not isinstance(res, dict) or 'choices' not in res:
            print(name, st, 'ERROR', res, f'{dt:.0f}s'); continue
        c=res['choices'][0]; u=res.get('usage',{})
        try: n=len(json.loads(c['message']['content'])['claims'])
        except Exception as e: n=f'unparsed: {c["message"].get("content","")[:200]}'
        print(name, st, c.get('finish_reason'), 'claims', n, 'in', u.get('prompt_tokens'), 'out', u.get('completion_tokens'), 'reason', (u.get('completion_tokens_details') or {}).get('reasoning_tokens'), f"${u.get('cost')}", f'{dt:.0f}s', res.get('provider'))
        open(f'{sys.argv[1]}/{name}.{model.split("/")[1]}.json','w').write(json.dumps(res))
