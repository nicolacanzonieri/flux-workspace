<<<<<<< SEARCH
        if (annot.type === 'comment') {
            const minSize = 16;
            const initSize = Math.max(b.width, b.height);
            let newSize = initSize;
            let finalLeft = b.left;
            let finalTop = b.top;

            if (handle === 'se') {
                const d = (dx + dy) / 2;
                const maxSize = Math.min(currentW - b.left, currentH - b.top);
                newSize = Math.max(minSize, Math.min(maxSize, initSize + d));
                finalLeft = b.left;
                finalTop = b.top;
            } else if (handle === 'nw') {
                const d = (-dx - dy) / 2;
                const anchorRight = b.left + b.width;
                const anchorBottom = b.top + b.height;
                const maxSize = Math.min(anchorRight, anchorBottom);
                newSize = Math.max(minSize, Math.min(maxSize, initSize + d));
                finalLeft = anchorRight - newSize;
                finalTop = anchorBottom - newSize;
            } else if (handle === 'ne') {
                const d = (dx - dy) / 2;
                const anchorLeft = b.left;
                const anchorBottom = b.top + b.height;
                const maxSize = Math.min(currentW - anchorLeft, anchorBottom);
                newSize = Math.max(minSize, Math.min(maxSize, initSize + d));
                finalLeft = anchorLeft;
                finalTop = anchorBottom - newSize;
            } else if (handle === 'sw') {
                const d = (-dx + dy) / 2;
                const anchorRight = b.left + b.width;
                const anchorTop = b.top;
                const maxSize = Math.min(anchorRight, currentH - anchorTop);
                newSize = Math.max(minSize, Math.min(maxSize, initSize + d));
                finalLeft = anchorRight - newSize;
                finalTop = anchorTop;
            }

            annot.width = newSize / currentW;
            annot.height = newSize / currentH;
            annot.x = (finalLeft + newSize / 2) / currentW;
            annot.y = (finalTop + newSize / 2) / currentH;

            this.updateResizeBox();
            this.renderAnnotations();
            return;
        }
=======
>>>>>>> REPLACE
