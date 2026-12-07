# Product direction (Phase 2A decision record)

* **Long-term primary consumer path: one photo, minimal interaction.** A person takes or picks a photo and gets a character; at most a couple of confirm/skip taps. The five-expression strip remains the primary path **for now** because it gives the highest quality (Phase 1B measurements) and the photo path is still limited (one pose, face morphs only, three models, higher memory).
* **Direction for the photo path** (not built, listed so work stays aligned): replace the two unconfirmed-licence segmentation weights (`MODEL_LICENSING.md`), cut peak memory, and derive the other four expressions without the user supplying them. None of that is promised here; each needs its own quality gate against the illustrated style.
* **Illustrated, never photorealistic.** The look is the hand-drawn graphite/ink/sepia style of Touch Chess (`touch_style_v2`). Any new capability that pushes towards photorealism (for example a photo-faithful texture) is out of scope.
* **Quality before speed and size**; memory stability before processing speed, without lowering artwork resolution or style by default.
* **Local only.** No accounts, cloud, telemetry, ads or recurring cost.
* **Not in this phase:** rigging, independent arms/hands, attachment points, actions, wider side views. Their reserved slots exist in the format.
