# feat/web-motion

| Task | What | State |
| --- | --- | --- |
| CU-208 | Shared movement and the dark look for the web app; the chat in a frame of its own, with a search, a menu for each message and a way to the newest one | Built. Unit tests, types, lint and build pass here. The browser tests run in CI |
| CU-209 | The same on the other pages: order of the groups, menu for a member, hold to confirm, photos beside each other, amounts that roll, short messages, outlines while loading, empty lists | Built, as above |

Not changed: the server, the contract, and what anybody may do.

Known limits

- The search of the chat looks through the messages that are loaded, and offers to load older ones.
- One tick means that the server has the message. CircleUp does not know who read it.
- The order of the groups and the dark look are kept in this browser only.
