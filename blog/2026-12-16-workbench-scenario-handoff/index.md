---
title: "How to hand off a CRADLE Workbench scenario"
description: "Test which CRADLE Workbench source stays in one browser profile and how to give a reviewer an exact copy."
slug: workbench-scenario-handoff
authors:
  - name: Zuch Huang
    title: Cloudbrowser
tags: ["Experiment design", "Workbench"]
draft: false
---

A Workbench tab can still show your draft when you reopen it tomorrow. A
reviewer who opens the same address may see the starter scenario instead.
Here is a small test that shows where the draft lives and how to hand off the
exact source for another person to review.

<!-- truncate -->

## Make a disposable example

Open the [Workbench](/workbench/) in a browser profile where you don't have
drafts you need to keep. Paste the following source over the starter and
select **Generate visualization**. It represents two fictional Linux instances
on a documentation-only network and one review event. The addresses are
placeholders for visual inspection.

```cradle
metadata() >
    name("QuarterlyReviewDemo"),
    eventType("sequence").

instances() >
    instance("reader"),
    instance("fixture").

instance("reader") >
    os("linux", "22.04").

instance("fixture") >
    os("linux", "22.04").

networks() >
    network("demo_lan").

network("demo_lan") >
    subnet("192.0.2.0/24"),
    endpoint("reader", "192.0.2.10"),
    endpoint("fixture", "192.0.2.20").

events() >
    preEvent(),
    mainEvent(),
    postEvent().

mainEvent() >
    event("inspect_fixture").

event("inspect_fixture") >
    instance("reader"),
    needRoot(false),
    pauseBeforeRun(0),
    pauseAfterRun(0),
    description("Review a fictional fixture manually.").
```

In **Topology**, look for `reader`, `fixture` and `demo_lan`. Switch to
**Event flow** and look for `inspect_fixture`. We use these labels to tell this
draft apart from the sample. The Workbench is a preview. Use the
[compiler quick start](/docs/getting-started/quick-start/) for validation and
compilation before considering any deployment.

## Check the two ways back in

1. Reload the Workbench in the profile where you edited the source. In our
   test it still showed the exact draft.
2. Open the plain Workbench address in a fresh browser context. Our reviewer
   still saw the starter and couldn't find the draft by using the address.
3. Back in the author profile, select **Export .cradle**. Check the filename
   and send the file through your normal review channel. For this experiment
   the export was named `QuarterlyReviewDemo.cradle` and the bytes matched the
   draft we pasted.
4. In the reviewer context, select **Import .cradle** and choose the exported
   file. The Workbench asks before replacing different source already there.
   After confirming in our disposable context, the source matched the export.
   The same two nodes, network and event appeared in the corresponding views.

That last comparison is more useful than telling a reviewer what the page
should look like. If they see a different set of labels, ask which file they
imported before discussing the scenario.

## When the saved profile is in the cloud

On December 15, 2026 UTC we repeated the persistence check in a saved cloud
Chrome 158.0.8127.88 profile. We filled the editor, confirmed that the browser had stored the
source, explicitly paused the browser and started it again. In a fresh tab
in that same saved profile, the source hash and view labels matched the
original draft. We used a disposable [Cloudbrowser virtual browser](https://cloudbrowser.tv/virtual-browser) and limited its website
access to the Workbench domain.

The reload and file handoff ran in two separate local Chrome 159.0.8154.59
contexts. The
hosted run checked the saved source and the rendered labels before and after
pause and resume. Both checks covered the browser-side preview. Provisioning
the sample machines or running the event requires a separate backend check.

I work on Cloudbrowser. AI assisted with the test harness and draft.
