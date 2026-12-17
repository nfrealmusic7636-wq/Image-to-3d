# TRELLIS adapter: setup and local test

## Use a real community Space
    npm i @gradio/client
    TRELLIS_SPACE=owner/space-name     # any community TRELLIS Space
    HF_TOKEN=hf_...                    # optional, free account token = bigger free GPU quota
3D output switches to the Space automatically. Force it per capability with ADAPTER_MESH=trellis.
If both TRELLIS_SPACE and MESHY_API_KEY are set, TRELLIS_SPACE wins.

## Test against a local copy of the Space's interface
    pip install gradio
    npm i -D tsx sharp
    tools/trellis-mock/run_all.sh MOCK_VARIANT=classic DETAIL=medium
    tools/trellis-mock/run_all.sh MOCK_VARIANT=multi   DETAIL=low      # newer Space version
    tools/trellis-mock/run_all.sh MOCK_QUOTA=1                         # free-quota error
    tools/trellis-mock/run_all.sh TIMEOUT_MS=400                       # timeout
The mock has the same endpoints (/preprocess_image, /image_to_3d, /extract_glb) and keeps the
generated model per session, like the real Space. It returns a small cube, not a real model.
